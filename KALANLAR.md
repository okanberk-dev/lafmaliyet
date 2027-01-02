# Kalanlar (31 Aralık 2026; §1 10 Aralık sabahı)

Tek kalan-iş defteri bu dosyadır. Kullanıcı **"kalanlardan devam et"** derse hemen aşağıdaki **"BURADAN DEVAM"** bölümünü oku ve
oradan başla. Mantıksız ya da yapılanla çelişen iş yapılmaz: [MANTIKSIZLAR.md](MANTIKSIZLAR.md)'ye yazılır
(§2). Tarihçe burada tutulmaz: git geçmişinde ve `SURUM-NOTLARI.md`'dedir. Aşağıdaki bir satır "BURADAN DEVAM" ile çelişirse
**"BURADAN DEVAM" geçerlidir**.

## BURADAN DEVAM (2 Ocak 2027)

**Yeni oturum (kullanıcı "kalanlardan devam et" dediğinde): yalnız bu bölümü okuyup sıradaki işten başla.**
Yarım işlerin her şeyi [docs/planlar/kalan/devir/BENIOKU.md](docs/planlar/kalan/devir/BENIOKU.md)'dedir: kullanıcıya sormadan oradan sürdür. Aşağısı (§0 ve sonrası) başvuru içindir; bir işe gerekince ilgili başlığı aranır. İki depo var: bu depo ("panel", Asil yönetim paneli) ve `okanberk-dev/lafpos` ("kasa"; AsilPOS kasası ve Uzaktan). Kullanıcı
yazılımcı değildir: kısa ve sade Türkçe yazılır. İşin sürmesi için gereken her şey bu iki depodadır; oturum bulutta ya da başka bir
bilgisayarda açılabilir.

### Son durum

<!-- durum -->
| Ne | Nerede |
| --- | --- |
| Ana daldaki panel | 0.222.1 (Sayımları topla: girişi başka yere yapılan sayılmış mal da sorulur); öncesi: 0.222.0 (#732, Menü › Şube menüleri: Tuzla ve Marina'nın kasa menüsü panelde, fiyat, kaldırma ve geri koyma buradan; canlı kasada değişikliğin inme süresi **denenecek**); öncesi: 0.221.0 (#731, birlikte sayım: yer başına bir açık sayım, kim hangi bölümde yazar; "Sayımı bitir"den sonra sayfa kasanın yanıtını kendiliğinden yakalar; göç 0172, yalnız dizin; iki gerçek telefonla **mağazada denenecek**); öncesi: 0.220.0 (#729, sesli asistan yeni sürümden sonra kendiliğinden güncellenir, konuşma sesi en üst model; güncelleme panel açılınca ya da bir kasa bağlanınca başlar; İşlem geçmişi'nde "kendiliğinden güncellendi" satırı **görülecek**); öncesi: 0.219.0 (#727, şubelerle sınırlı yönetici yazılı asistanı kendi şubelerinde kullanır; gerçek modelle **denenecek**); öncesi: 0.218.3 (yalnız kasada satılan 11 ürünün kasadaki görseli verildi, göç 0171: kimliği ve adı tutan, görseli boş, siteye bağlı olmayan ürüne yazar, canlı kopyada denenemedi (bulut oturumunda yok); hangi ürünlere yazıldığı İşlem geçmişi'nde, **sahip bakacak**); öncesi: 0.218.2 (#726, asistan kasada işaretlenen ürün ikramına kart açmaz, mal girişi kartı kapalı ayı söyler); öncesi: 0.218.1 (#724, asistanın zayi kartı açıkken kapatılan şubeye kayıt yazılmaz; şubelerin bir kısmını gören yöneticiye Siparişler'de "Bütün şubeler" ve Tükendi'nin bütün şubelerde kapattığı söylenir); öncesi: 0.218.0 (#721, asistan önceden izin verilen işi seçilen günlerin sabahında sormadan yapar; varsayılan kapalı, göç 0170, **denenecek**); öncesi: 0.217.1 (#722, sesli asistan kişinin konuştuğu dilde yanıt verir, hep "siz" der); öncesi: 0.217.0 (#720, asistan panelde görünen şubeyi değiştirir ve site satışlarını yeniden okur); öncesi: 0.216.0 (#719, sesli asistan yazılı asistanın bütün işlerini yapar: küçük işi hemen, riskli işi iki kez sorarak; **mikrofonla denenecek**); öncesi: 0.215.0 (#718, sesli asistan Ayarlar › Asistan'dan tek düğmeyle güncellenir; düğmeye sahip 0.217.1'den sonra bir kez basacak); öncesi: 0.214.0 (#717, asistan açık söylenen küçük işi hemen yapar, riskli işi iki kez sorar; gerçek modelle **denenecek**); öncesi: 0.213.0 (asistan kritik stok eşiğini, faturanın şubesini, "Alım yok" işaretini, Tutarlılık bulgularını, kontrol listelerini, karaoke sayacını ve kişisel hatırlatıcıyı da onay kartıyla yapar; kontrol maddesi, karaoke ve hatırlatıcı müdüre de açık); öncesi: 0.212.0 (asistan nakit planını, Gelir-gider'i, sabit gideri, yatırımı ve gitmeyen kasa e-postasını da onay kartıyla yazar, gerçek modelle denenmedi; aynı adlı gider nakit planında iki kez sayılmaz); öncesi: 0.211.1 (sabah e-postası onay bekleyenleri aynı gün ikinci kez göndermez); öncesi: 0.211.0 (sabah e-postası takılan bölümü beklemez, hangisinin eksik kaldığını Günlük işler yazar; içeriği değişen ürünün alerjen hatırlatması; asistanın Claude kütüphanesi yenilendi, gerçek modelle denenmedi); öncesi: 0.210.1 (asistan kapalı aya harcama kartı açmaz; mağazanın kapalı aya düşen harcaması karar kutusunda); öncesi: 0.210.0 (veritabanı kapanınca sahibe e-posta, gerçek kesintide denenmedi; süresi dolan personel belgesi zilde; pencereden çıkınca donan sayfa düzeldi); öncesi: 0.209.1 (seyrek açılan sekiz sayfa ilk açılışta daha az bekletir); öncesi: 0.209.0 (mağazanın ve depoların bölümleri tek Bölümler sayfasında, yer üç boyutlu görünür, rafa dokununca bölüm seçilir, göç yok, **mağazada denenecek**); öncesi: 0.208.0 (mağazada Etiketler sayfası, etiket yazıcısının rulosu ve kendi ölçünüz, **gerçek yazıcıda mağazada denenecek**); öncesi: 0.207.0 (asıl yönetici biten mağaza sayımını siler, 30 gün içinde geri alır; göç 3 boş sütun); öncesi: 0.206.3 (mağazanın ürün, bölüm ve etiket ekranları yanıt gelmeyince ne yapılacağını yazar); öncesi: 0.206.2 (kasayı bırakırken aynı anda gelen iş hata vermez), 0.206.1 ("Sayımları topla", sayım onayında görünmeyen ürünün çıkan malını fazla yazmaz); öncesi: 0.206.0 (asistanın ürün, hammadde ve fiyat önerisi kartları, göç yok); öncesi: 0.205.0 (uyarılar ne olduğunu, neyin kaydedildiğini ve ne yapılacağını kısa kodla söyler; "Kopyala" düğmesi, Hata kaydı'nda kodla arama); öncesi: 0.204.0 (asistanın tedarikçi hesabı kartları: borç yaz, ödendi, vade, bekle, ayrı alım, kasa satırını ayrı tut; ödeme kartı kapanacak borçları gösterir); öncesi: 0.203.1, üç küçük açık; 0.203.0, küçük düzeltmeler: el terminalinin sesi okutmanın sonucuna göre, toplu fiyattan sonra etiketin yolu; 0.202.1–0.202.4, mağaza sayımının ve okutmasının düzeltmeleri, göç 0167. Daha öncesi `SURUM-NOTLARI.md`'de. **Canlıdaki** Ayarlar sayfasının en altında yazar |
| **Yayın düşerse** | Önce `https://ladmin.laffogato.net/api/health`: `db: down` ise neden kod değildir, derleme veritabanına bağlanamıyordur (27 Aralık'ta #659, #660 ve #662 böyle düştü; canlıda eski sürüm kalır, bozulmaz). Temiz iş yine ana dala gider (sahip, 27 Aralık 2026). Veritabanı dönünce yalnız **en son** yayın yenilenir: sıradaki birleştirme ya da Vercel'de "Redeploy"; hepsi birlikte çıkar. Kota ve plan sahibindir (docs/BILDIRIMLER.md › Panel kapalıyken dış izleme ve veritabanı kotası) |
| Yayındaki kasa | 0.148.0 (#499, mağazada biten sayım ve onaylanan belge kasaya birkaç saniyede iner; kafe kasası bu soruyu sormaz; gerçek telefonla **mağazada denenecek**); öncesi: 0.147.0 (#498, 0.146.0 ile birlikte çıktı: kasa asistanı ilk açılışta kendisi kurulur ve her sürümden sonra güncellenir; mağazada stok adedini söyler, etiketi yazıcıya gönderir; gerçek yazıcı ve mikrofonla **mağazada denenecek**); öncesi: 0.145.2 (#496, Raporlar'da ayın 1'i geçen haftanın aynı günüyle karşılaştırılır, AsilPOS Uzaktan'da da); öncesi: 0.145.1 (#495, asistan aynı ürünü yeniden eklemeden önce adisyonda kaç tane olduğunu yazar, boş kalan adisyonu söyler); öncesi: 0.145.0 (#494, kasa asistanıyla düğmeyi ya da F8'i basılı tutarak konuşulur, satış ve ödeme ekranda iki kez onaylanmadan alınmaz; gerçek mikrofon ve kiosk penceresindeki izin **mağazada denenecek**); öncesi: 0.144.0 (#493, AsilPOS Uzaktan'da "Kasa asistanını kur" düğmesi; kurulum gövdesi gerçek hesapta geçici asistanla denendi, düğmeye sahip basacak); öncesi: 0.143.2 (Pavo'nun 1 Ocak 2027'den sonra keseceği tahsilat belgesi ve yemek kartı ödeme belgesi adisyonda ve işlem geçmişinde kendi adıyla görünür, **kafede denenecek**); öncesi: 0.143.1 (#491, yarıda durdurulan etiket işinin yenilemediği etiketler "Fiyatı değişenler"de kalır, **mağazada denenecek**; öncesi: 0.143.0, #490, ağdaki fiş yazıcısına ulaşılamayınca kasa söyler; öncesi: 0.142.0, #478, uyarılar ne olduğunu ve ne yapılacağını kısa kodla söyler, cihazda alınan para kaybolmaz ve iki kez alınmaz; öncesi: 0.141.2, sayımda yazılamayan satır panele gerçek nedeniyle gider, panel 0.202.1 ister; öncesi: 0.141.1, #486, kısayol hatası günlükte Türkçe harfleriyle; 0.141.0, #484, kasanın ağ adresi değişince haber; 0.140.0, "Panelden belgeleri al" eksik ürünleri de getirir; 0.139.2 ve 0.139.3, ürünü kasada olmayan belge ya da sayım varken ürünler gün kapalıyken de kendiliğinden iner; 0.139.1, sayımda kasanın saati ve kodu iki üründe olan ürün; öncesi: 0.136.0, #479, panel geri gelince bekleyen gün sonları hemen ve sırayla gider; öncesi: 0.135.1, #477, Windows kısayolu meşgulse kurulum yeniden dener; öncesi #476, platformun reddettiği paket aşaması kasadan yeniden denenir; #475, adresi değişen Pavo'yu kasa kendisi bulur; üçü de **mağazada denenecek**. Öncesi #474, işletme kendi logosunu yükler; göç 0045'e kadar) |
| Açık PR, yarım iş | Sahip 31 Aralık'ta "kalanlarla devam et" dedi: 1 Ocak beklenmeden sürülür. Mağazanın yedi işi (0.206.1–0.209.0, kasa 0.143.1), VUK 598'in belge adları (kasa 0.143.2) ve T33–T36 bitti; asistanın 29 kartı, sesli asistan (panel ve kasa) ve kalıcı izinler de yayında. Yarım kalan tek iş T37'dir, aşağıdaki tabloda. Önceki oturumlardan kalanlar (T43), bulguları ve verilmiş kararlar: **[docs/planlar/kalan/devir/BENIOKU.md](docs/planlar/kalan/devir/BENIOKU.md)** |
| **Veritabanı** | 27 Aralık'ta Neon'un ücretsiz payı bitti, panel 10.40–18.56 arası kapalı kaldı; sahip Neon'u ücretli plana aldı. Veritabanı sahibin Coolify sunucusunda ayrı bir projeye taşınacak (sahip, 27 Aralık): araçları ana dalda, taşıma günü sırası docs/planlar/coolify-tasima.md; saati sahibe önceden söylenir. Panelin kendisi sonra oraya geçer. Eski veritabanı silinmez |
| **Paneli önceki sürüme döndürme** | Mağazada **bölüm sayımı** açıkken, kasadayken, onay beklerken ya da onaylanıp uygulanmamışken panel 0.178.0'dan öncesine döndürülmez: önce sayım bitirilip kasada uygulatılır ya da iptal edilir (docs/MAGAZA-STOK.md §16 › Bölüm sayımı › Sürüm) |
| **0.190.0 öncesine dönüş** | Açık bir "Sayımları topla" belgesi ya da mağaza bölüm sayımı varken dönülmez: önce kasada uygulatılır ya da iptal edilir; göç geri alınmaz (docs/MAGAZA-STOK.md › Önceki sürüme dönüş) |
| Sıradaki iş | Aşağıdaki tablonun ilk satırı, sonra sırayla. Mağazada sahibin deneyecekleri [devir/kontrol-listesi.md](docs/planlar/kalan/devir/kontrol-listesi.md) B, her yayından sonra ajanın bakacağı A8 |
<!-- /durum -->

Önce bu tabloyu gerçekle karşılaştır: açık PR'lar (`gh api repos/okanberk-dev/lafmaliyet/pulls -q '.[].title'`, kasa için `lafpos`),
`SURUM-NOTLARI.md` ve kasanın `CHANGELOG.md`'si. Açık PR varsa yeni iş açmadan önce onu bitir.

### Sahibin geçerli sözleri

- Biten ve bütün denetimleri yeşil olan iş tek tek ana dala gönderilir, her biri için ayrıca sorulmaz. Yarım iş ana dala gitmez.
- Kararı ajan verir, önerilen yoldan gider. Yalnız canlı veri, ortam değişkeni, yayın ayarı, parola, silme ve güvenlik sahibindir.
- Zorla gönderim ve dal silme yok. Commit'te ve PR başlığında yapay zekâ izi olmaz; PR açıklamasının sonundaki araç imzası serbesttir (27 Aralık 2026); commit kimliği RiosenBeq'tir.
- **Mağazanın sayım verisi asla silinmez.** Mağazanın açık sayımını ajan sürdürmez, bitirmez, onaylamaz; canlı stok yalnız okunur. Panelin "Sil"i (0.207.0) yalnız asıl
  yöneticinindir, sayımı gizler ve 30 gün geri alınır; kayıt veritabanında kalır, kalıcı silme yazılmaz. Ajan hiçbir sayımı silmez.
- Mağaza ekranında yeni her yazı iki dilde (Türkçe ve İngilizce) yazılır.
- Kullanım sınırı: beş saatlik %99'da durulur, yenilenince kendiliğinden sürülür. Haftalık %99'da her şey durur (sahip, 2 Ocak), bitenler ana dala gider, bu bölüm
  güncellenir.
- Gerçek yazıcı, barkod okuyucu, el terminali ya da Windows kasası isteyen şey denenmiş sayılmaz, "mağazada denenecek" yazılır.

### Bir iş nasıl yapılır

1. Tarifi oku: [docs/planlar/kalan/isler.md](docs/planlar/kalan/isler.md) (işin numarasıyla; ortak kurallar başında). Kasa işlerinin
   tarifi de oradadır; önce kasanın `AGENTS.md`'si okunur.
2. Ana daldan kısa konu adlı bir dal aç; adı `claude/` ile başlamaz (oturum öyle bir dalla açıldıysa yeni dal açılır). Aynı anda tek iş.
3. Önce düşen test, sonra kod. Bitince yazanı görmemiş ayrı bir ajan okur; bulgular düzeltilir.
4. Sürüm (kasada `api/_kontrol.ts` `DEMO_SURUM` da), sürüm notu (sade Türkçe), bu dosya, gereken belgeler; panelde ayrıca `npx tsx scripts/asistan-bilgi.ts` ve
   `npx tsx scripts/turkce-ascii.ts`. Biten işin tarifi `isler.md`'den silinir.
5. Commit daldaki önceki kimlikle yazılır (`git log --no-merges --author=RiosenBeq -1 --format='%an <%ae>' origin/main`); ortak yazar, "generated with", oturum
   bağlantısı ya da model adı yazılmaz.
6. Birleştirme: `bash scripts/pr-birlestir.sh <depo> <PR> <SHA> <sürüm> "<Türkçe başlık>"` arka planda; depo `okanberk-dev/lafmaliyet`
   ya da `okanberk-dev/lafpos`, sürüm artmadıysa `-`. Denetimleri bekler, yalnız hepsi yeşilse birleştirir, yayını bekler. Paneli 22:00–03:00 arası birleştirmez. Kasanın ana dalına giren her commit canlı kasalara
   güncelleme olarak gider: yalnız belge ya da test değişen kasa PR'ı tek başına birleştirilmez, sıradaki kasa işiyle gider.

**Bulut oturumunda:**

- `gh pr ...` komutları çalışmaz (GraphQL kapalı), `gh api repos/...` çalışır. Taslak PR `gh api -X POST repos/<depo>/pulls/<no>/ccr/ready_for_review` ile hazıra alınır:
  `gh api -X POST repos/okanberk-dev/lafmaliyet/pulls -f title="..." -f head=<dal> -f base=main -f body="..."`.
- Kasa işine başlamadan `okanberk-dev/lafpos`'un oturuma ekli olduğuna bak. Ekli değilse okunabilir (herkese açık) ama gönderilemez:
  panel işlerinden devam et ve kullanıcıdan kasa deposunu da seçerek oturum açmasını iste.
- Panel Node 24 ister (`PATH=/opt/node24/bin:$PATH`), kasa Node 22 ile de çalışır. Postgres kurulu ama kapalıdır (`service postgresql
  start`); boş bir veritabanı açılıp `TEST_DATABASE_URL=... npm run test:db -- tests/<dosya>`. Ağır denetimleri GitHub koşar.
- Birleştirme isteği geri çevrilirse kullanıcıya PR'ın adresi verilir; "Merge" düğmesine kendisi basar.
- Bu ortam PR açıklamasının sonuna kendi imza satırını ekler. Sahip 27 Aralık 2026'da bu kuralı kaldırdı: iki depoda da "iz denetimi"
  açıklamaya bakmaz, satırı silmek gerekmez. Commit iletisi, yazarı ve PR başlığı denetlenir.

### Kalan işler, sırasıyla

Tarifler [docs/planlar/kalan/](docs/planlar/kalan/) klasöründe: KALAN = `isler.md` (numarası aynı), ETİKET =
`etiket.md`, DİL = `ingilizce.md`.

| Sıra | No | Depo | İş | Tarif, dikkat |
| --- | --- | --- | --- | --- |
| 7 | SES | panel, kasa | **Sesli asistan (sahip, 1 Ocak).** Yazılan her dilim yayında: panel 0.214.0–0.220.0, kasa 0.144.0–0.147.0 (K5, mağaza işleri dahil). Canlı panel asistanı 2 Ocak'ta sahibin isteğiyle güncellendi, bundan sonra kendiliğinden güncellenir. Kasanınki ilk açılışta kendisi kurulur. Kalan: gerçek mikrofon denemesi ([kontrol-listesi.md](docs/planlar/kalan/devir/kontrol-listesi.md) B 27–30), sonra denemede çıkanlar ve P5'in kalanı, kasada K4 (iptal, indirim, ikram) | [devir/sesli-asistan.md](docs/planlar/kalan/devir/sesli-asistan.md): kararlar, sıra, istem. Denemeden önce yeni iş eklenmez |
| 8 | T37 | panel | Sınırlı yöneticiye asistan: yazılı asistan açık (0.219.0): 18 okuma, 9 kart. Aç / kapa tek yerde: `src/lib/assistant/arac-kapsami.ts` › `SINIRLI_KANALLAR`. Kalan: Claude bağlantısı, ses, fiş fotoğrafı, yalnız mağazası ya da yalnız internet satışı olan yönetici | KALAN. Her dilim ayrı güvenlik okumasından geçer. Bilinen sınır: müdüre düşürülen yöneticinin cihazındaki eski sohbet silinmez |

Bitenler: T01–T13 (#469), T14 (#470), T15, T16, T17 (#472), T18 (kasa #474), T19 (#652), T20 (0.188.0), T21 (#653), T22, T23, T24 (0.187.0, 0.204.0), T25 (0.206.0; kalan 29 kart 0.212.0, 0.213.0 ve 0.217.0), asistanın sormadan iş yapması (kalıcı izinler, 0.218.0), T26, T27, T28 (#473), T29 (#471), T30 (kasa #476), T31 (0.203.0), T32 (0.197.0), T33 (#706), T34 (#708), T35 (0.211.0), T36 (#707 yılbaşı testleri, #712 hesap motorunun bölünmesi), güvenlik uyarısı olan alt kütüphaneler (#713), T44 (0.194.0), T45 (0.196.0), VUK 598'in belge adları (kasa 0.143.2; Token ile Pavo'ya sorulacaklar kasanın `docs/KALANLAR.md` §3'ünde), seyrek açılan sekiz sayfa (0.209.1) ve İngilizcenin P1–P5 dilimleri.

**Madame Coco'nun yazılacak işi kalmadı (2 Ocak 2027):** kalan, sahibin mağazada yapacaklarıdır ([kontrol-listesi.md](docs/planlar/kalan/devir/kontrol-listesi.md) B; #4, #5 ve #6 sayım #16 ile toplandı, kasa 30 Aralık 16:03'te uyguladı; körlemesine yeniden basılmaz). Açık: Mağaza'da 83 ürün, 1.389 adet fazla görünüyor, aynı mal Main stok'ta da kayıtlı. Sebep: kasanın sayımda bilmediği mal sonradan öbür yere mal kabulle girilmiş, toplama bunu sormamıştı (0.222.1'de düzeldi). Canlı stok düzeltmesi sahibin onayını bekliyor; ajan dokunmaz.
GitHub denetimleri hesabın ödeme kilidi yüzünden 1 Ocak'tan beri başlamıyor: kilit açılana dek aynı denetimler yerelde koşulup birleştirilir (sahip, 2 Ocak). Kasanın tarayıcı denemesi 05:00'i
(iş gününün değiştiği an) geçerse "Dünün günü açık" diye düşer; kod hatası değildir, o bölüm yeniden koşulur.

Küçük açık kalmadı. Bilinen sınır (kasa, para hatası değil): hafta ayın 1'i Pazartesi başlayınca (1 Şubat ve 1 Mart 2027) Raporlar'ın "Bu hafta"sı ayın 2'sinden itibaren önceki
ayın ilk günleriyle karşılaştırılır, çünkü "Bu ay" ile aynı aralıktır; etiketi doğru söyler. İstenirse aralıkla birlikte seçilen düğme de gönderilir.
Bakılıp böyle bırakılanlar: açık pencere tarayıcının geri düğmesinden sonra o sayfaya dönülünce yazılanlarla yeniden açılır (istenen budur);
haftalık e-posta takılan bölümü bekler ama gidemezse salı ve çarşamba kendiliğinden yeniden dener; asistanın hammadde fiyatı kartı ekran gibi 0'ı kabul eder ve
%100 düşüşü uyarır.


**1 Ocak provası (31 Aralık):** testler saat 1 Ocak 2027'ye alınarak koşuldu; altı dosya o gün düşecek, yani hiçbir PR birleşemeyecekti (#707 ile düzeldi). Hepsi testin
kendi tarih varsayımıydı, panelde hata yoktu. Prova doğru çıktı: 1 Ocak'a girilince düzeltmesi olmayan iki dalın denetimleri o dosyalarda düştü, düzeltmeyle geçti.
Provanın görmediği bir saat vardı: ayın 1'inde 03.00–05.00 arası (UTC'de yeni ay, iş günü hâlâ eski ay) sayım uyarısı testi düşüyordu (#706 ile düzeldi).
Benzer tuzak: kasa raporunu `todayTR()-1` ile kuran test 00.00–05.00 arasında düşer, iş günü `businessDate()`'tir. Yıl ya da ay dönümünden önce aynı prova yinelenir: `faketime` ile ve ayrı bir Postgres'le.

Bir kez takılan test (`tests/yedek-geri-yukleme.test.ts` › "belgesiz yedek", 26 Aralık'ta #646'nın CI'ında 90 saniyede süre aşımı): 31 Aralık'ta yüklü makinede on iki
kez koşuldu, bir kez de takılmadı. Yine düşerse önce geri yüklemenin veritabanı kilidi beklemediği kanıtlanır, çünkü aynı kod gerçek geri yüklemede de çalışır.

Kasada ara sıra düşen `tests/etiket-bekleme.test.ts` #468'de çözüldü: hata serviste değildi, test yazıcının sırasını şansa
bırakıyordu.

### Mağazada denenecekler (sahip)

En yenileri (panel 0.190.0–0.211.0, kasa 0.133.0–0.143.2) [devir/kontrol-listesi.md](docs/planlar/kalan/devir/kontrol-listesi.md) B bölümündedir; önce onlar sorulur.

- **Bölüm sayımında belge sorusu (panel 0.198.0, stoğu bilinen bir üründe):** Mağaza'dan depoya bir transfer aç, malı
  okut ve taşı ama tamamlama. Mağaza'nın bir bölümünü say, bitir, sonra transferi tamamla. Sayımın onayında "Bu mal, sayılan bölümlerden sayılmadan önce mi
  çıktı?" en üstte çıkmalı, Onayla kapalı olmalı; "Evet" deyince ürünün toplamı raftaki adet kalmalı. Onayladıktan sonra Stok özeti raftaki adedi yazmalı.
- **Okutmanın sesi (panel 0.203.0):** el terminalinde katalogda olmayan bir barkod okut: kalın hata sesi gelmeli. Kayıtlı ürünü okutunca tiz bip.
- **Toplu fiyattan sonra etiket (panel 0.203.0):** iki üründe toplu fiyat değiştir: sonuçta "Etiket PDF'i" düğmesi çıkmalı, yalnız o ikisini basmalı.
- **Etiket yazıcısının rulosu (panel 0.208.0, mağazada denenecek):** bilgisayara bağlı etiket yazıcısında Katalog › Etiketler'den bir ürünü okut, "Etiket boyu"nda
  yazıcıdaki rulonun ölçüsünü seç (listede yoksa "Kendi ölçünüz"), PDF'i %100 ölçekle bas: yazılar etiketin içinde kalmalı, barkodu kasanın okuyucusu okumalı.
- **Asistanın tedarikçi kartları (panel 0.204.0, ana işletmede):** asistana "... tedarikçisinden bugün ... liralık mal aldık, faturası gelecek" yaz:
  kart açılmalı, tutarı bir kez daha sormalı, onaydan sonra Tedarikçiler'de o alım görünmeli. Borcu olan tedarikçiye ödeme yazdırınca kart kapanacak
  borçları tek tek göstermeli.
- **Yanıtı gelmeyen düzeltme (panel 0.205.0):** el terminalinde bir mal kabulde "Barkodu düzelt"i aç, doğru ürünü okut, kablosuz ağı kapatıp onayla:
  pencere nedenini ve sonunda P-2 ile başlayan bir kod yazmalı, "Kopyala" düğmesi çıkmalı. Ağı açıp yeniden onaylayınca düzeltme bir kez işlenmeli.
- **Uyarının kodu (panel 0.205.0):** telefonda interneti kapatıp bir kayıt dene: kart ne olduğunu ve kodu yazmalı, Kaydet düğmesini örtmemeli; internet gelip
  kayıt yapılınca "Kaydedilmedi" diyen kart kalkmalı. "Kopyala"ya basıp bir mesaja yapıştır: ad, tutar ya da parola çıkmamalı.
- **Kesinti sonrası (panel 0.200.0):** bir kasayı internetten çıkar, küçük bir mal girişi yap, iki gün sonra bağla: giriş panelde kendi gününde durmalı.
  Yayından sonraki sabah tek sabah e-postası ve tek hatırlatıcı bildirimi gelmeli, Ayarlar › Günlük işler tek ve olağan bir çalışma göstermeli.
- **Unutulmuş belge (panel 0.198.0):** bir mal kabul aç, malı okut, tamamlama; malı say ve sayımı onayla. Mal kabulde Tamamla'ya basınca pencere ürünün
  sayıldığını yazmalı. Tamamlamadan vazgeçin, belgeyi iptal edin.
- **Bağlantı yokken okutma (panel 0.197.0):** telefonda açık bir sayımı ya da mal kabulü internet varken açın, 10 saniye bekleyin. Uçak kipini
  açıp sayfayı yenileyin: sayfa açılmalı, üstte "Bağlantı yok" yazmalı. Birkaç ürünü okuyucuyla, birkaçını kamerayla okutun, sayfayı bir kez daha
  yenileyin: okutmalar durmalı. Uçak kipini kapatın: okutmalar kendiliğinden gitmeli, "Sayfanın tamamını aç" çıkmalı. iPhone ve Android'de denenir.
- **Ürünü düzelt (panel 0.196.0):** açık mal kabulde bir ürünün yanındaki "Ürünü düzelt"e basın, adedi azaltın (ör. 10 yerine 4), doğru ürünü okutun. "4 adet geçer: bu
  üründe 10 yerine 6, öbüründe 3 yerine 7" gibi yazmalı; onaylayınca iki ürünün adedi değişmeli, belgenin toplamı aynı kalmalı. "Düzeltilen barkodlar"da
  "Düzeltmeyi geri al" ile geri gelmeli. Ürün iki bölümde okutulduysa hangi bölümden geçeceğini sormalı.
- **Yarım kalan açma (panel 0.195.1):** telefonda ya da el terminalinde Mal kabul aç formunu doldurun, "Mal kabulü aç"a ("Start receipt")
  basar basmaz kablosuz ağı kapatın; hata yazınca ağı açıp aynı düğmeye yeniden basın: belge bir tane açılmalı. Aynı şey Sayım aç'ta da denenir.
- **Barkodu düzelt (panel 0.195.0):** açık mal kabuldeki bilinmeyen barkod satırında "Barkodu düzelt"e basın, el terminaliyle doğru ürünü okutun. Okutma
  belgeye değil pencereye yazılmalı, "… adet bu ürüne geçer" yazmalı; onaylayınca bilinmeyen satır kalkmalı, toplam adet aynı kalmalı, Tamamla açılmalı.
  Yanlış seçildiyse "Düzeltilen barkodlar"da "Düzeltmeyi geri al". Telefonun kamerasıyla da denenir.
- **Bölümü listeden seçerek sayım (panel 0.192.0):** Sayım aç, yer olarak depoyu seç, "1. bölüm"ü işaretle, birkaç ürün okut, bitir,
  onayla; kasa uygulayınca yeni sayımda "2. bölüm"ü seç, aynı üründen de okut: Stok özeti iki bölümün toplamını yazmalı. "2. bölüm" yeniden sayılınca yalnız onun
  adedi değişmeli. El terminaliyle: bölüm listesi açıkken okutunca hata sesi çalmalı ve hiçbir şey yazılmamalı. Depoya mal kabulde de aynı liste çıkmalı.
- **Teslimatı ürün ürün yanıtlama (panel 0.202.0, Sayımları topla ekranında, sayımdan sonra girilmiş bir mal kabul sorulursa):** soruyu yanıtlayın, altındaki
  "Bütün ürünler için aynı değil mi?"ye basın. Rafına bakıp yanıtı farklı olan ürünü işaretleyin: önizlemede yalnız o ürünün toplamı değişmeli.
  Yanıttan sonra bir sayımın işaretini kaldırın: o sayımda da bulunan ürün varsa adıyla yeniden sorulmalı. İşareti geri koyunca eski yanıtınız dönmeli.
- **Sayımları topla (panel 0.194.0):** eski sayımlar "1. bölüm", "2. bölüm" diye hazır gelmeli, bölüm yazılmadan listeden
  değişmeli; iki sayıma aynı bölüm seçilince "Aynı yer iki kez sayıldı" yazmalı ve önizlemede toplam değil yenisinin adedi durmalı (denedikten sonra geri seçin).
- Tuzla'nın ileri tarihli fiyatı (panel 0.188.0): yalnız Kasa menüsü kaynağı "panel" olan şubede görünür; bugün öyle şube yoksa denenecek bir şey yok.
  Site bağlantısı kaldırılırken onay penceresi, Tuzla'nın planlı fiyatı varsa onu da saymalı.
- Asistanın yeni kartları (panel 0.187.0): bir hatırlatıcıyı "yarına al" deyip onayla, sonra Geri al; Ödemeler'de eski güne dönmeli. Bir
  faturanın kategorisini değiştirip geri al, gelir-gider aynı kalmalı. Cuma günü "cumaya ertele" deyince hangi cuma olduğunu sormalı.
- Asistanın hafızası (panel 0.185.0): "Hatırla: raporlar kısa olsun" de, yeni sohbette rapor iste; "Hatırla: wifi parolası kahve"
  geri çevrilmeli; "Bunu unut" deyince asistan Ayarlar › Asistan'ı göstermeli.
- Mal girişi (kasa 0.132.0 ve panel 0.186.0 birlikte): panelde bir malzemeye bugünün faturasını işle, kasada Yönetim › Mal girişi'nde
  "Listeyi yenile"ye basıp o malzemeyi seç; uyarı yalnız onun altında çıkmalı. "Maliyetleri çek"ten sonra siteye bağlı olmayan bir ürünün
  maliyeti raporda görünmeli.
- Etiket: bütün satırlar açıkken küçük yazılar okunuyor mu, barkod ilk okutmada geçiyor mu.
- Etiketin kendi boyu (kasa 0.127.0): "Başka boy" ile ruloya uyan ölçü, kesiksiz ve ortalı çıkıyor mu; büyük etikette parçalar
  arasında çizgi var mı. Fiyatı değişen birkaç üründe listeden toplu basma (kasa 0.128.0).
  Bir mal kabulden "Etiketleri bas" ve "Satış alanındaki adet kadar" (kasa 0.129.0).
- İngilizce Windows kasası: Başlat menüsündeki adlar, "Setup notes", bilgisayar açılınca başlangıç penceresi ve müşteri ekranı,
  "Till preparation"ın dört sorusu.
- Depoyu bölümlere ayırma (açık sayım kapandıktan sonra): on rafı tek seferde açma, "ürünün hepsi" ve "1 adet" ile okutma, raf
  notuna göre süzme, taşımayı geri alma, geçmiş taşımalar.
- Bölüm sayımı (panel 0.178.0, açık sayım kapandıktan sonra): az ürünlü bir rafı "Bu bölümü say" ile sayıp öteki rafların
  değişmediğine bakma; iki kişi iki rafta aynı anda; el terminaliyle bölüm seçince hemen okutma ve bölüm seçmeden okutunca hata sesi;
  telefonun kamerasıyla bölüm değiştirme.
- Kasada ürün aramasında "Son bilinen yeri": uygulanan bir sayımdan sonra "Ürünleri yenile"; kasiyer bunu "hâlâ orada" diye mi anlıyor.
- Raf: Ürün bul'da "Düzelt"; uygulanmış sayımda toptan raf düzeltme; transfer sayfasında "Raf notlarını da taşı"; el
  terminalinde raf düğmesine dokunup hemen okutma.
- Telefon bildirimleri (panel 0.183.0): "Kontrol listesi bildirimleri"ni açıp vardiyada yapılmamış listeyle 10:00, 14:00, 18:00 ya da
  22:00'yi bekleme; personelin isteği yalnız kendi şubesinin müdürüne düşüyor mu; ana ekrana eklenmiş iPhone'da ve İngilizce telefonda.
- Yeni içgörüler (panel 0.184.0): her notun bağlantısını açıp rakamı karşılaştırma; birkaç hafta sonra eşikler yerinde mi (harcama %30
  artış, 28 günde 3 gün tükenme). Yanlış ya da gereksiz not çıkarsa hangisi olduğu yazılır.
- Uzaktan'da "Panel erişimi" (kasa 0.131.0): birini davet edince ya da rolünü değiştirince satır Geçmiş'te hemen görünüyor mu; yönetici
  hesabıyla girilince kart hiç görünmüyor mu.
- Fiyatsız ürünü gerçek okuyucuyla okutup fiyatını yazarak satma ve fişi; telefona gelen bildirimin İngilizcesi.

### Sahibin vereceği kararlar

Liste KALAN §3'te; küçük kümelerle, önerisiyle birlikte sorulur. Bekleyenler: kontrol listesi hatırlatmasının
saatini Vercel'in zamanlayıcısı da başlatsın mı (`vercel.json`, yayın ayarı; bugün açık panel sekmesi, yedekte GitHub başlatır, GitHub
saatlerce gecikebiliyor; kod üçüncü bir tetiğe hazır, hatırlatma yine bir kez gider),
iki deponun `AGENTS.md`'sine eklenecek cümleler. Sınırlı yöneticinin asistanında şimdilik önerilen yol geçerli, sahip isterse değişir: malzeme maliyeti
söylenmez, yalnız mağazası olana kapalı, ücret hiç söylenmez, günlük soru sınırı öbür yöneticilerle aynı.

## 0. Nasıl devam edilir

### Önceki durum (25 Aralık 2026; güncel olan yukarıdaki "BURADAN DEVAM")

25 Aralık'ta ana dal 0.161.0'daydı (göç 0157'ye kadar). 0.149.0'dan sonra girenler tablonun altındaki
başlıklarda. 22, 23 ve 24 Aralık'ta girenler: #586–#595 zinciri
(0.124.0, tablosu aşağıda) ve şunlar:

| PR | Sürüm | Ne |
| --- | --- | --- |
| #596 | 0.125.0 | Mağaza ve yurt dışı şubesinin kendi Uzaktan anahtarı ve e-posta markası |
| #597 | 0.127.0 | Mağazada iç depolar ve depo transferi (0.126.0, göç 0148), telefonla okutma (0.127.0) |
| #598 | 0.129.0 | Yurt dışı mağazasının Satışlar sayfası (0.128.0), stok uyarıları, açılış sayımı ve konsolda kasa eşleştirmesi |
| #599 | 0.130.0 | Yönetici seçilen şubelerle sınırlanabilir, şubenin içinden yönetici davet edilir (göç 0149, 0150) |
| #600 | 0.131.0 | Kataloğda olmayan barkod okutulur, ürün tanıtılınca kendiliğinden eşlenir (göç 0151); sınırlı yönetici düzeltmeleri |
| #601 | 0.132.0 | Mağaza ile kafelerin hesapları birbirinin verisini görmez |
| #602 | 0.133.0 | Mağazada ürün adıyla ve rengiyle arama |
| #603 | 0.134.0 | Mağazanın kasa raporu açılış gününden başlar, ekranı şubeye uyar |
| #604 | yok | CI'da veritabanı testleri dört paralel parçada |
| #606 | 0.136.0 | Onaylar ve Teslim defteri mağazada ve yurt dışı şubesinde, şubenin parasıyla |
| #605 | 0.137.0 | Mağazanın kendi Yardım'ı, şubenin dilinde |
| #607 | 0.138.0 | Mal kabule çeki listesini dosyadan ekleme (göç 0152, yalnız dizin) |
| #608 | 0.138.1 | Müdürün uyarı kartında kapattığı ses ve seçtiği hoparlör uyarıya işler |
| #609 | 0.139.0 | Mağazada raf ve ürün etiketi, barkodsuz ürüne mağaza içi kod |
| #610 | 0.140.0 | Panelin dili kişiye bağlı: altyapı, giriş, kabuk, Hesabım (göç 0153) |
| #611 | 0.141.0 | Mağazada ürün başına az kalan eşiği |
| #612 | 0.142.0 | Bugün, Genel bakış, Onaylar, Zayi & ikram ve Siparişler iki dilde |
| #614 | 0.143.0 | Mağaza ekranları ve retleri iki dilde |
| #613 | 0.144.0 | Kasa raporu, Teslim defteri ve Sayım iki dilde |
| #616 | 0.145.0 | Mağazanın açılış düzeltmeleri; az kalan eşiği kasaya gider |
| #615 | 0.146.0 | Kontrol listeleri, Vardiya, Maaşlar, Karaoke, Ödemeler, Nakit planı ve harcamalar iki dilde |
| #617 | 0.147.0 | Açılış provasında çıkan panel kusurları (göç 0155) |
| #618 | 0.148.0 | E-posta, bildirim, zil ve asistanın yanıtı alıcının dilinde |

**Depo bölümleri (#620, 0.151.0; göç 0156).** Depo adlı bölümlere ayrılır, okuturken bölüm seçilir, Ürün bul ve Stok özeti bölümdeki
adedi yazar ([docs/MAGAZA-STOK.md](docs/MAGAZA-STOK.md) §16 › Depo bölümleri). İkinci dilim: bölümler arası
taşıma (#627, aşağıda). Canlı mağazada İç depolar'ın açık, en az bir depo ve kasanın seviyesinin 3 olması gerekir;
deneme kipinde bölümler boş kalır. Kasada "Bölüm sayımı" adının "Kategori sayımı" olması kasa deposunun işidir.

**Sıradaki işler, sırasıyla (24 Aralık):**

1. ~~**`dil-ev-dili` (P7)**~~ birleşti (0.150.0, aşağıda).
2. **Dilin kalan dalgaları:** kafenin Satışlar'ı ve Fiyatlar (W3); ürünler, reçete ve hammaddeler; faturalar, tedarikçiler ve Paraşüt;
   vergi ve komisyonlar; dışarıdan Claude bağlantısının talimat ve araç metinleri (W13b); kafenin yöneticisinin Yardım'ı; kafelerin
   indirilen dosyaları (W15). Bitenler: Ayarlar (0.182.0), konsolun sayfaları (0.181.0), mağazanın yöneticisinin Yardım'ı ve yabancı şubenin
   indirilen dosyası (0.168.0).
3. **Küçükler:** aşağıda `magaza-prova-panel`, `magaza-acilis-panel` ve `yonetici-sube-kapsami` başlıklarının altında numaralı.
4. **Mağaza açılışı:** sıra yerelde uydurma verilerle baştan sona denendi (24 Aralık); Uzaktan'ın bu sıradaki ekranları ve
   gerçek donanım denenmedi. Canlı kurulum sahibindir.

**Mağazanın Yardım'ı (#605, 0.137.0).** Mağazanın kendi Yardım'ı: yönetici mağaza seçiliyken,
müdür ve personel kendi mağazasında, şubenin dilinde ([docs/MAGAZA-STOK.md](docs/MAGAZA-STOK.md) §17). Özellik kataloğunda
`varyant` artık "var"; öbür "sırada" satırlar koda bakılarak denetlendi, karşılıkları henüz yok. Kafelerin Yardım'ı aynı
(`tests/fixtures/yardim-kafe.golden.json`; menü ya da kafenin Yardım'ı bilerek değişince `tests/helpers/yardim-sabit.ts`'teki
komutla yenilenir). Bugün, Kontrol listeleri ve Vardiya'nın düğme adları İngilizce metinde artık
İngilizce (#615). Kalanlar: "menü adları" sorusu yalnız menüsü Türkçe olana (dil seçmemiş yönetici) çıkar; kasada bir düğmenin
adı değişince Yardım'daki adı ve testteki liste (`KASA_ADLARI`) elle güncellenir.

**Yönetici şube kapsamı (#599, 0.130.0).** Yönetici seçilen şubelerle
sınırlanır; Konsol › Şubeler ve kasalar › şube › "Şubenin yöneticileri" şubenin içinden yönetici davet eder, "Yönetici ekle"
"Bütün şubeler" ya da "Seçili şubeler" sorar. Kural `docs/ROLLER.md` › Şubelerle sınırlı yönetici. Sınırlamayı sahip
yapar (§5); o ana dek kimse sınırlı değildir, davranış aynıdır. Bilinçli tek değişiklik: Türk lirası şubelerinin hepsi tek tek
seçilmiş bildirim adresi, yurt dışı şubesinin belgesini ve isteğini artık almaz.

**Onaylar ve Teslim defteri (#606, 0.136.0).** Onaylar ve Teslim defteri her kartı ve satırı
şubesinin para biriminde yazar, farklı para birimleri hiçbir yerde toplanmaz (Teslim defteri "Tümü"de para birimi başına ayrı
toplam). Personelin kasa, kasadan çıkan, kapalı gün ve zayi istekleri yabancı şubede de gönderilir; mağazanın sabah
e-postasına kendi "Onay bekleyenler"i eklendi. Kural `docs/ONAYLAR.md` ve `docs/PARA-BICIMI.md` › Dönüşen ekranlar; test
`tests/onaylar-para-db.test.ts`. Kasa düzeltmesi ve geç rapor isteği mobil parayı (M-Pesa) da taşır; karar bekleyen tutarlı istek
şubenin para birimini kilitler (`tests/kasa-mobil-istek-db.test.ts`, `tests/para-kaydi-kilidi-db.test.ts`). Bıraktığı: iki sayfanın ve isteklerin Türkçe metinlerinin mağazanın
dilinde yazılması (sonradan çevrildi).

`yonetici-sube-kapsami` diliminin bıraktıkları (her biri ayrı iş):

1. Kasa deposu: AsilPOS Uzaktan üyeliğinde üye başına şube seçimi bitti (kasa 0.93.0, Erişim › kişinin "Şubeler"i); kimin
   hangi kasayı göreceğini sahip seçer.
2. Panel asistanı, sesli asistan ve Claude bağlantısının şubelerle sınırlı yöneticiye açılması: araç katmanı kişinin
   şubelerinden okumalı.
3. Şube başına dönem kapanışı (bugün ay bütün şubeler için kilitlenir).
4. Birden çok yurt dışı şubesini kapsayan yönetici ve o şubelerin "Tümü"sü (ayrı para birimleri toplanmaz).
5. İşletme kimliği: ikinci bir Türk işletmesi gelirse ürün kataloğu, cari ve ayarlar işletmeye göre ayrılmalı; gider
   kategorileri, şubesiz kapalı gün ve ortak kontrol listesi de işletme başına olmalı (o zaman sınırlı yönetici yazabilir).
6. Şubesiz işlem geçmişi satırlarının bütün Türk lirası şubeleri olan sınırlı yöneticiye açılması (karar ister).
7. Şubesiz personelin bildirim kitlesinin ekran kuralıyla (KP-56 kural b) aynı hâle getirilmesi (karar ister).

Bilerek kapalı kalanlar: yedek, veritabanı, günlük işler ve hata kaydı yalnız bütün şubeleri gören yöneticidedir.

**Birleşti (26 Aralık): kasa bağlantısı okuyanın dilinde (dal `dil-asilpos-ayar`, #647, 0.174.0, göç yok).** Ayarlar'daki ve şubenin sayfasındaki AsilPOS
kartları, kasanın durumu, kasa anahtarı, Uzaktan anahtarı, geçiş günü, Silinenler ve bunların eylemlerinin iletileri iki dilde; Türkçesi, saklanan
satır, işlem geçmişi ve kasaya giden yanıt aynı ([docs/DIL.md](docs/DIL.md) › Kasa bağlantısında kurallar). Açılış saatlerinin işlem geçmişinde
gün adları artık farklı (Pzt, Sal, Çar, Per, Cum, Cmt, Paz); eski satırlar olduğu gibi. Kalanlar:

1. Konsolun sihirbazları, Kasa durumu tablosu, lisans sayfası ve "Şubeyi sil" kartı 0.181.0'da çevrildi (P4).
2. Ayarlar sayfasının kendisi 0.182.0'da çevrildi (P5). AsilPOS kartının "Bağla" penceresindeki ürün seçici Türkçe.
3. AsilPOS Uzaktan'ın kendi Türkçe hata cümlesi İngilizce görende genel cümleyle değişir; nedeni İngilizce söylemek kasa deposunun işidir.

**Birleşti (26 Aralık): depodaki ürünler bölümlere hızlı ayrılır (dal `bolumlere-ayirma`, #645, 0.173.0, göç yok).** Birden çok bölüm tek seferde
açılır; Bölümsüz'deki mal okutmayla, sayımdaki raf notuyla ya da sayımla süzülüp taşınır; geçmiş taşımalar ve eşanlamlı arama taşıma
ekranında ([docs/MAGAZA-STOK.md](docs/MAGAZA-STOK.md) §16 › Hızlı ayırma). Kalan: raf notu yanlış yazılmış okutma "Birden çok yerde
sayıldı"da görünür, not sayımın sayfasından düzeltilir; geçmiş taşımalar listesinden geri alma yok (yalnız son taşımanınki).

**Birleşti (26 Aralık): Şubeler ve şube ayarları okuyanın dilinde (dal `dil-sube-ayar`, #643, 0.172.0, göç yok).** Şubeler, düzenleme penceresi, bir
şubenin ayar kartları, özellik ve ayar adları ile bu ekranların eylemlerinin iletileri iki dilde; Türkçesi, saklanan satır ve işlem geçmişi aynı
([docs/DIL.md](docs/DIL.md) › Hangi ekran İngilizce). Kalanlar:

1. Şube ayarlarında Türkçe kalan kartlar (İngilizce sayfada `lang="tr"`): yemek kartı ve platform süreleri Komisyonlar'la birlikte. AsilPOS
   kartları yapıldı (#647). Paket servis ve Paraşüt yalnız Türk kafesinin, çevrilmez.
2. Yalnız Yönetim konsolundan yapılan işlerin iletileri (şube açma, kapatma, silme, tür, ülke, iş türü, kasa kurulumu)
   konsolla çevrildi (0.181.0).

**Birleşti (26 Aralık): sayfa açılırken yapılan okutma "Son okutmalar"da kalır (dal `son-okutma-ve-sube-listesi`, #644, 0.171.1, göç yok).** Kafeye
kilitli hesabın sayfa verisinde mağaza ve yurt dışı şubelerinin adı, kimliği ve para birimi de artık yok (`kabukSubeleri`); ekranı aynı.

**Birleşti (26 Aralık): ürünün rafı Ürün bul'dan düzeltilir, transferde raf notları taşınır (dal `raf-duzeltme`, #642, 0.171.0; göç 0158: yalnız yeni
tablo).** Ürün bul'da Düzelt ve Yer yaz; uygulanmış transferde "Raf notlarını da taşı"; uygulanmış sayımda "Yanlış raf notunu değiştir";
bölümler arası taşıma ürünün yerini de yazar; sayımda son raflar düğme, yarım saatten uzun aradan sonra kutu boş
([docs/PERAKENDE-KATALOG.md](docs/PERAKENDE-KATALOG.md) §9.4 › Yerin yazılması, [docs/MAGAZA-STOK.md](docs/MAGAZA-STOK.md) §16 › Raf notları).
Sayım, okutma, belge ve stok değişmez. Kalanlar:

1. Kasanın yeri göstermesi: kasada yapıldı ("Son bilinen yeri"), mağazada denenecek.
2. Mağazada denenecekler: önce yanlış yazılmış raflar sayımda düzeltilir, sonra uygulanmış transferde notlar taşınır; el terminalinde raf
   düğmesine basıp hemen okutmak.
3. Transfer tamamlandıktan sonra o raf yeniden sayıldıysa "Raf notlarını da taşı" o ürünü önermez (sayım transferden yeni bilgidir;
   transferin tamamlandığı an esas alınır, kasada uygulandığı an değil).

**Birleşti (26 Aralık): Kullanıcılar okuyanın dilinde (dal `dil-kullanici-sube`, #641, 0.170.0, göç yok).** Liste, ekleme ve düzenleme pencereleri, "Giriş
bilgileri", parola onayı, Roller kartı ve kullanıcı eylemlerinin iletileri iki dilde; Türkçesi, saklanan satır, işlem geçmişi ve kişiye giden
e-posta aynı. Karar: mağaza seçiliyken Roller kartı o mağazanın açık ekranlarını anlatır, kafede ve "Tümü"de tablo eskisi; ekleme
ve düzenlemede rol açıklaması kişinin formda seçilen şubesini izler ([docs/DIL.md](docs/DIL.md) › Mağazanın sözü). Kalanlar:

1. Yapıldı (#643): Şubeler, bir şubenin ayarları, özellik ve ayar adları, şube eylemlerinin iletileri ve yüklenen başlıkları.
2. Yapıldı (0.181.0): Yönetim konsolunun Kullanıcılar'la ortak parçaları (giriş bilgileri penceresi, parola alanı, onay metinleri).

**Birleşti (26 Aralık): asistan kasadan çıkanları, zayi ve ikramı, komisyonu, günlük ciroyu ve bugünün içgörülerini okur (dal
`asistan-okuma-araclari`, #640, 0.169.0, göç yok).** Yedi salt okunur araç; her biri ekranının kendi okuyucusunu çağırır. Zayi ve
ikram, karaoke ve hammadde fiyat geçmişi Claude bağlantısında da var. Kaydın notu, nedeni ve kişi adı verilmez; bir soruda en çok 31 gün
ya da bir ay. Araçlar yalnız bütün şubeleri gören yöneticinin (sınırlı yöneticiye açılması yukarıda, ayrı iş). Açık kalan:
gerçek modelle denenmedi (testler sahte modelle). Zayi & ikram'ın gün görünümü Tümü seçiliyken de bütün kafelerin kasa
satırlarını, her birini kendi adıyla gösterir (0.203.1).

**Birleşti (26 Aralık): mağaza ekranlarında ve aylık çalışma kitabında kalan Türkçe sözler (`dil-magaza-kalan`, #636, 0.168.0,
göç yok).** Yükleme iskeleti, içeriği okunamayan bildirim, açılış düzeltmesi cümlesi, harcamanın kaynak notu, yabancı şubenin dışa aktarım
dosyası ve dosya uçlarının açıklamaları kişinin dilinde; Türkçe görende her şey aynı ([docs/DIL.md](docs/DIL.md) › İndirilen dosyalar).
Panelin açtığı harcama kategorileri ve Onaylar'ın son kararları da okuyanın dilinde. Mağaza seçiliyken ekranlarda kafeye özgü söz yok, iki dilde;
kapalı ekranın başlığı kartıyla aynı (› Mağazanın sözü). Kalanlar:

1. Yapıldı (0.182.0): Ayarlar'daki dosya kartlarının kapalı nedeni ve yedek uçlarının iletileri.
2. Fatura kalemleri, tedarikçi fiyatları ve fatura belgesi uçlarının iletileri kendi ekranlarıyla (faturalar, ürünler ve reçete dalgası).
3. Kasa raporunun İngilizce e-postasında ve WhatsApp metninde kasanın yazdığı açılış düzeltmesi Türkçe kalır (karar ister).
4. Telefona kurulan uygulamanın kısayol adları Türkçe.
5. Hesabım › Şube görünümü hesabın bütün şubelerini anlatır; mağaza seçiliyken de kafenin ekranlarını anar.
6. Mağazada kapalı ekranın tarayıcı sekmesindeki adı, çevrilmemiş sayfalarda Türkçe kalır; sayfasıyla çevrilir.
7. Mağazanın Türkçe çalışma kitabı eski metniyle kalır (dosyanın baytları değişmesin diye); mağazanın sözüne geçmesi karar ister.

**Birleşti (26 Aralık): Ürün bul ürünün son bilinen yerini de gösterir (`raf-yeri`, #639, 0.167.0, göç yok).** Kaynağı kasada uygulanmış sayımın
raf notu ya da bölümü; miktar yok, ek yazım yok ([docs/PERAKENDE-KATALOG.md](docs/PERAKENDE-KATALOG.md) §9.4 › Son bilinen yer). Mağaza denemedeyken
stok "Deneme stoğu" yazısıyla, iç depolar açıksa yerlere dağılımıyla. Kalanlar:

1. Kasa menü kaleminin `raf` alanını satış ekranındaki aramada gösteriyor (alanı bilmeyen eski kasa yok sayar); mağazada denenecek.
2. Yanlış yeri düzeltmek, raf notlarını taşımak ve uzun aradan sonra kutunun boş açılması yukarıda (dal `raf-duzeltme`).

**Birleşti (26 Aralık): azalan ürün haberi (dal `az-kalan-haberleri`, #637, 0.166.0, göç yok).** Mağazanın az kalan ürünleri Bugün'ün
mağaza kartında, zilde, sabah e-postasında ve asistanın stok yanıtında; kafenin defter uyarısı zilde ve sabah e-postasında; şube
başına tek satır, aynı haber yinelenmez. Tamamlanmayı bekleyen depo transferi zilde. Eldeki stok'ta "Kaç gün yeter". Kafenin haberi zilde
en çok 10 dakika saklanır (gün sonu o kadar geç görünebilir; mal girişi ve asgari seviye hemen). Açık kalan:
tükenen ürün "az kalan" sayılmaz (tek kural sıfırı dışarıda bırakır), haberi de yok; istenirse ayrı iş.

**Birleşti (26 Aralık): sayım onaylanmadan önce bakılması gerekenler onay ekranında tek yerde söylenir (`sayim-onay-uyarilari`, #638, 0.165.0, göç yok).** Stoğu azalacak ürün, bilinmeyen barkod, kasada olmayan ürün, kasanın farkını göndermediği ürün, gönderilmemiş okutma ve "Sıfırla" için onaylayan işaret koyar; işareti sunucu da denetler. Hiçbiri yoksa onay eskisi gibidir ([docs/MAGAZA-STOK.md](docs/MAGAZA-STOK.md) › 11. Bitiş ve onay ekranı › Onaylamadan önce bakın).

**Birleşti (24 Aralık): İngilizce mağazanın ekibi paneli kendi dilinde görür (P7; `dil-ev-dili`, #619, 0.150.0, göç yok).**
`ekran.sube` kapısı açık: İngilizce şubeye bağlı, dil seçmemiş müdür ve personel panelin tamamını İngilizce görür. Kafelerde, Türkçe
mağazada ve dil seçmemiş yöneticide değişiklik yok. Dilini seçmiş kişi seçtiği dilde kalır; İngilizce mağazanın ekibindeyse Hesabım'daki varsayılan
dil ve Reçete defteri'nin başlığı onda da değişir, English seçmiş herkeste bulunamayan adresin sekme adı ve bilgisayarda asistan düğmesinin adı İngilizce olur. Giriş sayfası davetten
gelinse de cihazın dilindedir. Kalanlar:

1. ~~Müdürün asistan penceresi ve onay kartları~~ W13a ile İngilizce (#622); Hesabım'daki "bazı ekranlar henüz Türkçe" notu müdürde kalktı.
2. Reçete defteri çevrilmedi: dili İngilizce seçilen Türk lirası kafesinde ekran kapısı kapalı (`src/lib/dil/ev-ekranlari.ts`). Çevrilince
   liste boşaltılır; testi arar.

**Birleşti (25 Aralık): ay sonu tahmini, İçgörüler ve Kıyas kartı iki dilde (W11a; `dil-ay-sonu-icgoruler`, #629, 0.159.0,
göç yok).** Hesap ve seçim dile bakmaz; Türkçe görende sayfalar, Excel, asistanın ve Claude bağlantısının yanıtları aynı. Günlük özet her
dilde ayrı yazılır ve saklanır ([docs/DIL.md](docs/DIL.md) › Ay sonu tahmini, İçgörüler ve Kıyas). Kalanlar:

1. ~~**W11b:** Raporlar ve Gelir-gider'in kalanı~~ ve ~~**W11c:** Analiz ve Tutarlılık~~ yapıldı (aşağıda): W11 satırı bitti.
2. Öteki dalgalar yukarıda ("Dilin kalan dalgaları").

**Birleşti (25 Aralık): panelin küçük görünür kusurları (`panel-kucukler`, #630, 0.159.1, göç yok).** Tahmin
ayrıntısında "Döküm" yazısı okunur; otomatik raporun "Eksik: …" bölümü okuyanın dilinde; Hatırlatıcılarım mağazada "Mağaza"
der; kafenin geçiş günü metinleri, Ayarlar › AsilPOS kartı, eski kasaya dönüş onayı ve "Kasa kaynağı hâlâ eski kasa" notu yazılmış
Kasa raporunun sayıldığını söyler; sayım listesi ve sayımın kendi sayfası "Eğitimde uygulandı" der (yalnız onay yetkilisine);
ürün formunda ve etiket penceresinde klavyenin odağı kaybolmaz. Hesap, yetki ve kayıt aynı. Kalan:

1. Telefonda geçmiş günün başlığına binen "WhatsApp için kopyala" panelde değil: düğme kasanın Geçmiş günler ekranında, kasa deposunun işi.

**Birleşti (25 Aralık): Raporlar ve Gelir-gider iki dilde (W11b; `dil-raporlar`, #631, 0.160.0, göç yok).** Şube
karşılaştırma, Kayıp önleme, kafenin Kaçak raporu ve Gelir-gider'in tablosu, telefon görünümü, dökümleri, hücre ve not formları, online
satış kartı kişinin dilinde. Hesap motoru dile bakmaz; Türkçe görende sayfalar, Excel, asistanın ve Claude bağlantısının yanıtları
aynı ([docs/DIL.md](docs/DIL.md) › Gelir-gider ve Raporlar). Kalanlar:

1. ~~**W11c:** Analiz & senaryo ve Tutarlılık~~ yapıldı (aşağıda).
2. ~~**W8'in kalanı:** Sabit giderler ve yatırımların sayfaları~~ yapıldı (aşağıda).
3. **W15:** kafelerin indirilen dosyaları (Excel, CSV, PDF) Türkçe; yabancı şubeninki indirenin dilinde (0.168.0).
4. ~~**Kaçak raporu Türkçede, telefonda:** uzun döküm satırı kırılmaz, sabit sütun rakamları örter~~ yapıldı (W11c ile): 640 px altında iki dilde de kırılır.
5. Öteki dalgalar yukarıda ("Dilin kalan dalgaları").

**Birleşti (25 Aralık): Analiz & senaryo ve Tutarlılık iki dilde (W11c, W11 satırı bitti; `dil-analiz`, #632, 0.161.0, göç
yok).** Menü mühendisliği, senaryo simülatörü, Tutarlılık'ın kartları, tablosu, alım pencereleri ve bulguları kişinin dilinde; senaryonun
tutarları ve Alınan miktarı kişinin yazımıyla okunur. Hesap, eşik, sıra ve renk dile bakmaz; Türkçe görende sayfalar, Excel ve Claude
bağlantısının yanıtları aynı ([docs/DIL.md](docs/DIL.md) › Analiz & senaryo ve Tutarlılık). Kaçak raporunun uzun döküm satırı telefonda
Türkçede de kırılır. Kalanlar:

1. ~~**W8'in kalanı:** Sabit giderler ve yatırımların sayfaları~~ yapıldı (aşağıda).
2. **W15:** indirilen dosyalar (Excel, CSV, PDF) Türkçe; Tutarlılık'ın Excel'deki şube notu da.
3. Öteki dalgalar yukarıda ("Dilin kalan dalgaları").

**Birleşti (25 Aralık): sabit giderler ve yatırımlar iki dilde (W8 satırı bitti; `dil-sabit-gider`, #633, 0.162.0, göç
yok).** Özet, liste, geçmiş, gider ve yatırım pencereleri, onaylar ve bildirimler kişinin dilinde; tutar ve resmi kira kişinin yazımıyla
okunur. Hesap, sıra, süzgeç ve kayda yazılan dile bakmaz; Türkçe görende sayfa, Excel, asistanın ve Claude bağlantısının yanıtları
aynı ([docs/DIL.md](docs/DIL.md) › Sabit giderler ve yatırımlar). Kalanlar, sırasıyla:

1. **W15:** kafelerin indirilen dosyaları (Excel, CSV, PDF, muhasebe paketi) Türkçe.
2. **W3:** kafenin Satışlar'ı ve Fiyatlar.
3. Öteki dalgalar yukarıda ("Dilin kalan dalgaları").
4. Resmî terimin aslı ("VAT (KDV)", "withholding tax (stopaj)") daha önce çevrilen ekranların çoğunda ilk geçişte yazılmıyor (Gelir-gider,
   Genel bakış, Nakit planı, Ödemeler, Harcamalar, Analiz): ekran ekran eklenir; örnek `tests/dil-sabit-gider.test.ts`.

**Birleşti (26 Aralık): sayım onayında sayılmayan ürünün satırı ne olduğunu söyler (dal `sayilmayan-satir-anlami`, #635, 0.164.0, göç yok).**
Uygulanmayacak fark yazılmaz; ürün başka sayımda okutulduysa hangisinde olduğu, iptal edilen sayımda kalan okutmalar ve iptal
penceresinde okutulan adet görünür ([docs/MAGAZA-STOK.md](docs/MAGAZA-STOK.md) › 11. Bitiş ve onay ekranı). Saklanan fark, onay ve kasaya giden aynı.

**Birleşti (26 Aralık): mağazanın stok belgelerinde hiçbir okutma sessizce kaybolmaz (`stok-belgesi-korumalari`, #634,
0.163.0, göç yok).** Kapanmış belgeye gelen okutma barkodu, adedi ve cihazıyla saklanır, yetkili belgede görür; geç gelen eski bakiye
yenisinin üstüne yazılmaz; kaynakta bilinenden fazlası aktarılırken personel "Kaynağı kontrol edin" uyarısını, yetkili bütün listeyi
görür; bölümü sorulan ürün yanıtlanmadan ("Bilmiyorum" da yanıttır) belge tamamlanmaz; geri çekilen transferin düzeltmesi ters yönde
transferdir. Kasaya giden satırlar, eski belgelerin toplamları ve kafeler aynı ([docs/MAGAZA-STOK.md](docs/MAGAZA-STOK.md) §2, §9, §12, §16).
Kalanlar:

1. Yazılmayan okutmalar yalnız gösterilir; yeni belgeye aktaran bir düğme yok, yetkili elle girer.
2. Bu sürümden önce reddedilmiş okutmaların yalnız sayısı işlem geçmişindedir, barkodu bilinmez.
3. **Kasa işi:** kasa kapanmış belgeye okutmanın yalnız ilk 100'ünü yollar, kalanının sayısını kendi Denetim kaydına yazar. Kasa
   `belge_kapali` yanıtından sonra kalan parçaları da yollarsa hepsi karta düşer; panelde değişiklik gerekmez. O zamana kadar kart
   tam parça gelince kasanın Denetim kaydına bakılmasını söyler.

**Birleşti (25 Aralık): Panel asistanının penceresi, onay kartları ve sesi iki dilde (W13a; `dil-asistan`, #622, 0.156.0, göç yok).**
Kartın yazacağı iş dile bakmaz; bir dilde hazırlanan kart öteki dilde bir kez onaylanır ([docs/DIL.md](docs/DIL.md) › Onay kartları). Türkçe
görende metinler, kartlar ve ses aynı. Kalanlar:

1. **W13b:** dışarıdan Claude bağlantısının (MCP) talimatı ve araç açıklamaları bağlantının sahibinin dilinde; yalnız modelin okuduğu
   metinler (sistem istemi, bilgi tabanı, araç adları, `ToolInputError` iletileri) bugün Türkçe.
2. **Bitti:** sesli konuşmanın sesi ve dökümü de İngilizce olabilir. Kurulum kaydı bunu açar; 0.220.0'dan sonra kaydı kendiliğinden
   güncelleme yazar, düğmeye basmak gerekmez.

**Sesli asistan iş yapar (1 Ocak 2027, `sesli-asistan-her-is`, 0.216.0, göç 0169 yalnız ekleme).** Kural ve sınırlar: docs/ASISTAN-SES.md ›
Sesle iş yapma. Kalanlar:

1. **Bitti:** canlı ajan 2 Ocak'ta güncellendi; 0.220.0'dan sonra her yeni sürümde kendiliğinden güncellenir (docs/ASISTAN-SES.md ›
   Kendiliğinden güncelleme).
2. **Canlı ajanla deneme:** gerçek telefonda ve bilgisayarda Türkçe ve İngilizce konuşma. Ölçülecekler: dökümün gecikmesi, kart açıkken ajanın
   susması, sözün bitişinden karta geçen süre (Ayarlar › Asistan görüşmeleri › İş süresi).
3. **Kapsam dışı bırakılan:** sürekli dinleme, telefon arka plandayken görüşme, müdüre sesli sekme, ince ayarın kalanı (P5).
4. **P5'in ilk dilimi (`sesli-asistan-dil`, 0.217.1, göç yok):** yanıt kişinin konuştuğu dilde, hitap hep "siz" (docs/ASISTAN-SES.md ›
   Yanıtın dili ve hitabı). Ses kanalında denenmedi.

**Birleşti (25 Aralık): denemede uygulanan stok belgeleri deneme bitince gerçek sayılır, panel ucu (`deneme-devir-ucu`, #625, 0.154.0, göç 0157
yalnız ekleme).** Kasa uyguladığı belgeleri `uygulananlar`'dan okur, ne değiştiğini `gecis` ile bildirir; panel belgeleri gerçek
stok yapar, sayımların beklenen miktarını düzeltir, uygulanmamış deneme sayımlarını kasaya döndürür. Bağlantı yanıtı seviyeyi
3 söyler: kasa henüz bu uçlara gitmez, ekranlar aynı (`docs/MAGAZA-STOK-SOZLESME.md` › Denemenin devri). Ekran
metinleri ve seviyenin duyurulması #628'de; kasa tarafı kasa deposunda.

**Birleşti (25 Aralık): deneme bitince depo malları bölümlerine yerleşir (`devirde-depo-bolumu`, #626, 0.155.0, göç yok).**
Gerçek olan depo belgeleri `gecis` işleminde, canlı girilmişler gibi uygulama sırasıyla bölümlerine ayrılır; mesaj parça parça gelse
de sonuç aynıdır. Araya başka gerçek belge girmiş depo ayrılmaz, işlem geçmişi söyler (`docs/MAGAZA-STOK.md` › Depo bölümleri, "Deneme bitince").

**Birleşti (25 Aralık): denemenin devri duyurulur, metinler ve açılış işareti (`devir-metinleri-seviye-dort`, #628, 0.158.0, göç yok).** Bağlantı yanıtı seviye 4 der: kasanın devri bilen sürümü denemedeki belgeleri gerçek stok yapar, eskisi önceki gibi
çalışır. Seviye 4'te onay ve belge notu "deneme bitince kalır" der, denemede uygulanan sayım açılışı kapatır; yönetici ilk gerçek tam sayımı açılış
sayımı olarak işaretler. Duyuruyu geri almak tek satır, önceki dağıtıma Instant Rollback ile değil (`docs/MAGAZA-STOK.md` › Kasa uçları). Kasanın ana dalı da
seviye 4'ü konuşur, sözleşme metni iki depoda aynı. Panelde olup kasada eksik belgeyi geri getirme de kasada yapıldı ("Eksik stok
belgelerini geri getir").

**Birleşti (24 Aralık): deneme sürerken stok ekranında uyarı (`deneme-bitirme-uyarisi`, #624, 0.152.1, göç yok).** Kasası denemede olan ve
stoğu koruyan bitişi henüz bilmeyen mağazada Stok özeti ve sayım onayı denemeyi bitirmeden beklemeyi, denemede uygulanmış belge
yeniden girilmemesini söyler. Onay değişmez. Kural `docs/MAGAZA-STOK.md` › Deneme sürerken uyarı. Seviye 4'ün cümlesi #628'de.

**Birleşti (25 Aralık): depodaki malı bölümler arasında taşıma (`bolumler-arasi-tasima`, #627, 0.157.0, göç yok).** Sayım ya da
belge açmadan, ürün okutarak ya da listeden seçerek bir bölümden ötekine; deponun toplamı ve kasa değişmez. Bölümsüz'ü eksiye düşen
ürün aynı ekranda doğru bölümden düzeltilir. Kural `docs/MAGAZA-STOK.md` › Bölümler arası taşıma. Geçmiş
taşımaların listesi ve eşanlamlı arama 0.173.0'da geldi.

**Birleşti (24 Aralık): A4 indirim etiketi (`etiket-indirimli-pdf`, #621, 0.149.0, göç yok).** Etiket bas penceresinde "Eski fiyatı üstü çizili
yaz" (yalnız indirimde ürün varsa, kapalı başlar): eski fiyat üstü çizili, yeni fiyat büyük, yer varsa aşağı yuvarlanmış yüzde;
kapalıyken dosya bayt bayt aynı. Ürün formu fiyat düşürülünce eski fiyatı liste fiyatına yazmayı önerir. Kural
`docs/PERAKENDE-KATALOG.md` §9.3 ve §9.10. Toplu fiyat işleminden sonra etiketin nereden basılacağını söyleyen satır
0.203.0'da geldi.

**Birleşti (24 Aralık): e-posta, bildirim, zil ve asistan alıcının dilinde (P6; `dil-bildirim`, #618, 0.148.0, göç yok).**
Bütün iletiler iki dilde, `ileti` kapısı açık: dil seçmemiş kişide yalnız İngilizce şubeye bağlı hesapların iletileri değişir. Hesapsız adres
şubenin dilinde alır, WhatsApp gün sonu metni şubenin dilinde, asistan soranın dilinde yanıtlar (`docs/BILDIRIMLER.md` › Alıcının dili).
Sıradaki: dışarıdan Claude bağlantısı (W13b).
Küçük kalan: bir dilin gönderimi düşünce sabah e-postasının sonraki denemesinde kalan maddelerin yeniden okunması için toplam süre sınırı yok.

**Birleşti (24 Aralık): mağazanın açılış provası düzeltmeleri, panel (`magaza-prova-panel`, #617, 0.147.0, göç
0155).**
Satışlar'ın ay kutusu AsilPOS'un indirimini bir kez sayar, deneme e-postası AsilPOS'un yazdığı raporda gün sonu e-postasının
aynısı (gidenin rapor cümlesi günün kaydında durur), Kasa raporu'nda sistemin kendi sözleri okuyanın dilinde, mağazada kafe sözleri yok (geçiş günü onayı, Kontrol listeleri,
Kasa raporu yardımı), taslakken iptal edilen fiş okutmalarını gösterir. Sıradakiler:

1. ~~Otomatik raporun notundaki "Eksik: …" sözü İngilizce okuyana da Türkçe.~~ (0.159.1)
2. ~~Hatırlatıcılarım'ın üst satırı mağazada da "Kafe" der.~~ (0.159.1)
3. ~~Kafenin geçiş günü alanı, penceresi ve Ayarlar › AsilPOS kartı "hiçbir hesaba girmez" der; yazılmış
   Kasa raporu ise silinene kadar sayılır.~~ (0.159.1)

**Birleşti (24 Aralık): `dil-gunluk` (#615, 0.146.0, göç yok).** Kontrol listeleri, Vardiya, Maaşlar, Personel belgeleri
ve avansları, Karaoke ve doluluğu, Ödemeler, Nakit planı, Aylık harcamalar, İşçilik / ciro ve personelin Yardım'ı kişinin
dilinde (metin, hata iletisi, sayı ve sayı kutusu). Dil seçmeyende değişiklik yok. Bilerek Türkçe kalan: hazır ödeme
şablonları, paylaşılan ödeme listesi, işe giriş belgeleri (e-postalar ve zil satırları 0.148.0'da çevrildi). `ekran.sube` kapısının ön
koşulu olan yol listesi `docs/DIL.md` › Mağaza müdürünün ve personelinin yolları: hepsi çevrildi.

**Birleşti (24 Aralık): mağazanın açılış düzeltmeleri, panel (`magaza-acilis-panel`, #616, 0.145.0, göç yok).** Girilmemiş geçiş günü konsolda ve
mağazada söylenir, reddedilen gün sonu şubenin sayfasına götürür, stok koduyla sayım, kasada karşılığı olmayan sayım
onaylanmaz, yurt dışı şubesinin kasa raporunda yazarkasa yok ve M-Pesa ayrı satırda, az kalan eşiği kasaya menü kalemiyle gider
(`docs/ASILPOS.md` › Geçiş günü, `docs/MAGAZA-STOK.md`, `docs/KASA-RAPORU.md` › Ülkeye bağlı alanlar). Sıradakiler:

1. Kasa tarafı bitti: menü kalemindeki `azEsigi`'ni kasa 0.103.0 okur, tek akışta değişim kasa 0.102.0'da.
2. Var olan testlerin sabitlediği bir yer bilerek bugünkü gibi bırakıldı (23 Aralık 2026): "Tümü"nün "Toplamda yok" satırı
   Kaçak raporu'nda yok (öbür raporlarda var).
3. Bilinsin: az kalan eşiği kasaya gittiği için var olan üç testin beklentisi değişti (`tests/az-kalan-db.test.ts`,
   `tests/az-kalan.test.ts`, `tests/perakende-kasa-menu.test.ts`): eskiden yalnız eşik değişince menü işareti oynamazdı, şimdi
   oynar. Kafe menüsünün sabit dosyaları değişmedi. Toplu indirimin testi (`tests/magaza-urun-db.test.ts`) de
   artık fiyatı artıracak indirimin atlandığını bekler. Yurt dışı mağazasının Satışlar testi (`tests/yabanci-rapor-db.test.ts`)
   Ayarlar bağlantısı yerine asıl yöneticide konsolun düğmesini, öbür yöneticide kimden isteyeceğini bekler;
   `tests/yonetici-kapsami-sizinti-db.test.ts` iki yöneticinin Satışlar ve Kasa raporu'nun yalnız bu mağazalarda ayrıldığını sınar.

**Birleşti (23 Aralık): `dil-magaza` (#614, 0.143.0, göç yok).** Mağaza ekranları ve bütün retleri iki dilde; mağazaya ya da yurt dışı şubesine
bağlı hesapta panelde kafenin adı yerine şubenin ve panelin adı durur (`docs/DIL.md` › Panelin adı). Kafelerde değişiklik
yok; dil seçmeyende Türkiye mağazası da Türkçe kalır. Dil seçmemiş yönetici İngilizce mağazayı seçince Kaçak raporu ile
Satışlar'daki ay bilgisi formu artık mağazanın dilinde; formun sayı kutuları da o dilin yazımını okur (binlik virgül, ondalık
nokta). Sonraya kalan: panelin dışındaki bir adresin "Sayfa bulunamadı" ekranı hesabı bilmeden çizilir ve herkeste
aynı işareti taşır, istenirse mağaza hesabında panelin işaretine döner.

**Yayında (23 Aralık): `dil-altyapi` (#610, 0.140.0, göç 0153, yalnız ekleme).** Panelin dili kişiye bağlı: Hesabım,
Kullanıcılar, konsol ve giriş sayfalarından seçilir; kabuk, giriş, Hesabım, Hatırlatıcılarım ve ortak parçalar iki dilde,
dil bağlı personelin kasasına gider. Kural `docs/DIL.md`. Dil seçmeyen kimsede hiçbir şey değişmez. Kasanın eşi `kisi-dili`
(0.94.0); hangisinin önce yayına girdiği fark etmez. Sırada (hangi ekranın hangi dalgada çevrileceği `docs/DIL.md` › Hangi
ekran İngilizce tablosundan izlenir):

1. Kalan ekranlar yukarıda ("Dilin kalan dalgaları"). Ay sonu tahmini, İçgörüler, günlük ekranlar, e-posta, bildirim ve zil satırları, giderler,
   asistanın penceresi, konsolun sayfaları ve Ayarlar çevrildi (0.146.0–0.182.0).
2. Şubesinden gelen dilin kapıları (`EV_DILI_KAPILARI`): iletilerinki ve şubeye kilitli ekibin ekranlarınınki açık; sınırlı yöneticininki panelin tamamı çevrilince açılır.
3. Kendi dalgasına kalan ortak parçalar (`charts.tsx`, `same-as-toggle`, `sirket-tipi-formu`, `konsol-notu`, şube görünümü
   rozeti) çevrildi.
4. Var olan yöneticinin dili konsolun Yöneticiler penceresinden değiştirilmiyor (kendisi Hesabım'dan seçer); istenirse eklenir.
5. `docs/TERIMLER.md` üretilen dosyadır, İngilizce sözlük `docs/DIL.md` › Terimler'de.
6. **AGENTS.md sahibin onayını ister, dokunulmadı.** Eklenecek cümle: "Ekran metni kataloğa iki dilde yazılır (docs/DIL.md);
   çevrilmiş dosyada katalog dışında görünür metin durmaz, dil kişinindir, fiş şubenin."

**Birleşti (23 Aralık): `dil-kasa-sayim` (#613, 0.144.0, göç yok).** Kasa raporu (form, ay görünümü, Teslim defteri,
AsilPOS ve eski kasa günleri, kasadan çıkanlar, istekler, kapalı günler), kafenin Sayım ekranları (Stok sayımı, Tahmini stok,
Mal girişi, Eldeki stok, Geçmiş dönem) ve Onaylar'daki "Düzeltip onayla" formu kişinin dilinde: metin, hata iletisi, sayı ve
sayı kutusu. Dil seçmeyende değişiklik yok. Bilerek Türkçe kalan: işlem geçmişi, indirilen
dosyalar (kasa e-postası, WhatsApp metni ve zil satırları 0.148.0'da çevrildi). Saklanan sistem notları ekranda okuyanın dilinde
(docs/DIL.md › Saklanan metin).

**Birleşti (23 Aralık): `dil-bugun` (#612, 0.142.0, göç yok).** Bugün, Genel bakış, Onaylar, Zayi & ikram ve Siparişler
kişinin dilinde (metin, hata iletisi, sayı ve sayı kutusu). Dil seçmeyende değişiklik yok. Ayrı işleme: bekleyen kasa isteğinin
zil satırı şubenin müdüründe de görünür (`docs/BILDIRIMLER.md`). Zil satırları 0.148.0'da, ay sonu tahmini ve İçgörüler kartı
0.159.0'da çevrildi. Son kararların başlığı da Türkçe bırakılmıştı; sahibin 25 Aralık isteğiyle (İngilizce seçilince eksiksiz) #636'da
çevrildi. Kalan: sayısı 1 olan İngilizce metnin tekil denetimi
(`tests/dil-katalog.test.ts`) mağazanın eski kataloglarına (`src/lib/perakende`) henüz bakmıyor.

Uyarlanan testler: ekran sözünü kaynakta arayan testler çevrilmiş dosyayı `turkceKaynak` ile okuyor (savları aynı); bağlantı
yanıtının alan listesi `kisiDilleri` ile, sorgu listesi `kdil` ile uzadı; yönetici kapsamı ve üst çubuk testlerinde birer sav
yeni biçime uyarlandı. Çağrının kendisini arayan savlar da (dil parametresi eklenen yerler) yeni yazıma uyarlandı; dosya dosya
listesi #613'ün açıklamasında.

**Yayında (23 Aralık): `magaza-az-kalan-esigi` (#611, 0.141.0, göç 0154, yalnız ekleme).** Mağazada ürün başına az kalan
eşiği (form, toplu işlem, içe aktarma sütunu) ve mağazanın kendi eşiği (Stok özetinde). Kural `docs/MAGAZA-STOK.md` › Az kalan
eşiği. Kafeler ve kasanın aldığı ürün listesi aynı. Sırada:

1. **Eşiğin kasada okunması bitti** (kasa 0.103.0): panel eşiği 0.145.0'dan beri menü kaleminde gönderir (`azEsigi`), yalnız eşik
   değişince de menü işareti oynar. Kasanın Yönetim › Stok ekranı eşiği gelen ürünü onunla süzer; daha eski kasa kendi sınırıyla.
2. Bugün ekranı, zil, sabah e-postası ve asistan mağazanın az kalan ürününü söyler: yukarıda, azalan ürün haberi (0.166.0).
3. "Tümü" görünümü mağazanın az kalanını göstermez (bugünkü gibi).

**Sahibin 21 Aralık öğle sözleri (bağlayıcı):**
- "Her şeyi maine gönder ve kalanları güncelle" (21 Aralık öğle). 20 Aralık'ın "haftalık limit biterken birleştir" kuralının
  bu seferlik istisnası: hazır iki zincir (panel #573, #575–#585; kasa #418–#422) bu güncellemeyle ana dala alındı. Yarım
  dilimler (aşağıda "Dalda bekleyen") zincirde kalır ve sonraki toplu birleştirmeye girer; kural yine "parça parça değil,
  depo başına tek birleştirme".
- "Madame Coco mağazası açtık; barkodu tanımla, el terminaliyle okutunca hemen anlasın." Karşılığı: el terminali (ZEBRA
  TC21 DataWedge, USB/Bluetooth okuyucu) panelde (KP-47a, `docs/BARKOD.md`: sayım, mal kabul ve stok çıkışı belgesi, Ürün
  bul, Ürünler araması, ürün formu; kamera yedeği) ve kasada zaten çalışıyor; arama önce barkod, sonra stok kodu. Gönderilen
  dökümün 1403 barkodunun hepsi geçerli 13 haneli EAN-13 (0 ile başlayan yok, çakışma yok). Ürünleri sahip yükler (Mağaza ›
  Ürünler › İçe aktar; ajan canlıya yazmaz). #584 kategorisiz kalanı 68'den 2'ye indirdi (yalnız `1KRYLS`, ürün sayfasından).
  Panelin GTIN eşdeğeri bakmaması (12/13/14 hane, UPC-E; kasa bakıyor) `panel-barkod-denkleri` dilimiyle kapandı (0.118.1).
- "Kenya'da Paraşüt yok, yalnız Türkiye'de." Madame Coco ve öbür yabancı şubelerde Paraşüt yolu çalışmaz (bu zaten koddaki
  kural: Paraşüt lirası olmayan şubede çalışmaz).

**Sahibin 19–20 Aralık sözleri (bağlayıcı, §2'ye de işlendi):**
- "Tüm kalanları bitir, kasa deposuyla paralel git, tam yetki, hep önerdiğin gibi ilerle."
- "Her şeyi en son, haftalık limit biterken ana dala al; Vercel'de de kota var." Ana dala parça parça birleştirme yapılmaz:
  dallar zincirde bekler, en sonda depo başına **tek** birleştirme (panelde halkaların tabanı `main`'e çevrilir ve uç
  merge commit'le girer; kasada tek squash). Dal göndermek Vercel'de derleme başlatmıyor (yalnız `main` derlenir), bu
  yüzden dallar ve PR'lar serbestçe gönderilir.
- "Limit %95 olursa dur, sonraki yenilemeye otomatik devam kur." Sayaç okunuyor: oturumun kendi olay akışındaki son
  `rate_limit_event` iki pencerenin doluluğunu verir (beş saatlik ve haftalık; `list_events`, tür `rate_limit_event`,
  sayfa 40–60). Kural: beş saatlikte %95'e gelmeden koşan ajanlar durdurulur (bir inceleme ajanının başlaması tek
  seferde birkaç puan yer); haftalıkta %92–93'te yeni iş başlatılmaz, uçta tam CI koşulur, toplu birleştirme yapılır;
  yenilenmeden birkaç dakika sonrasına devam görevi kurulur. Ölçü (20 Aralık): dört şerit birlikte haftalığı dakikada
  yaklaşık 0,4 puan doldurur; dolu bir beş saatlik pencere haftalığın 15–20 puanıdır.
- "Eksik ya da olması gerektiğini düşündüğün özellik varsa ekle." Öneriler önce salt okur keşiften ve kodla doğrulayan
  süzgeçten geçer; para hesabını ya da canlı veriyi değiştiren, sahibin kararını isteyen öneri yapılmaz, §5'e yazılır.
- "Madame Coco ve benzerleri için barkod ve kod listesi tanımlı olsun, ekteki gibi; sen geliştir" (20 Aralık, ekinde
  tedarikçinin ürün dökümü). Karşılığı: Mağaza › Ürünler › İçe aktar tedarikçinin dökümünü olduğu gibi tanır
  (`tedarikci-dokumu`, #571, aşağıda). Yeni tedarikçi için kütüğe (`TEDARIKCI_BICIMLERI`) bir kayıt eklemek yeter. Dosyanın kendisi depoya girmez; içindeki firma adı, fatura numarası ve gerçek
  fiyat teste, belgeye, commit iletisine yazılmaz. Canlıya ürünü sahip kendi yükler (ajan canlı veri yazmaz).
- Ana oturum denetler, farkı okur ve zinciri kurar; uygulayan ve düzelten alt ajanlar Opus 5.5, bağımsız inceleme
  Fable 5.2. Yalnız test ve belge değiştiren dilimde ajan incelemesi yerine ana oturum farkı okur.

**Panel zinciri (21 Aralık toplu birleştirmesi):** her halkanın tabanı bir önceki halka; Actions kilitli olduğu için CI'ın
adımları uçta yerelde koşuldu (tür üretimi, tsc, lint, şema, asistan bilgisi, birim, veritabanı, derleme, personel sızıntı).

| PR | Dal | Sürüm | Ne |
| --- | --- | --- | --- |
| #575 | `kalanlar-20-aralik-aksam` | yok | Kalanlar: 20 Aralık birleştirmesi sonrası durum |
| #576 | `parasut-kapali-ay-testleri` | yok | #570'in son doğrulamasında testlerden kaçan üç dal için test |
| #573 | `as1-4-cok-adimli-plan` | 0.112.0 | Asistanda çok adımlı plan (göç 0146; paraya dokunur, bağımsız inceleme) |
| #577 | `ozet-tabani-sube` | 0.113.0 | Haftalık özetin tabanı şube ayarı (#574'ün yerine; #574 kapandı) |
| #578 | `parasut-iade-aciklari` | 0.113.1 | Paraşüt iadelerinin beş açığı (geçmiş kayıtlar toplu düzeltilmez) |
| #579 | `as1-5-personel-recete` | 0.114.0 | Asistanda personel ve reçete kartları, yüksek riskte çift onay |
| #580 | `p4-kirilgan-testler` | yok | Kırılgan kaynak metni testlerinin ilk on dosyası davranış testine |
| #581 | `fatura-belgesiz-suzgec` | 0.115.0 | Faturalar'da "Belgesi yok" süzgeci |
| #582 | `islem-gecmisi-tamami` | 0.116.0 | İşlem geçmişinde daha eski kayıtlar (aralık, tür, kişi, arama, CSV; yalnız yönetici) |
| #583 | `as1-6-sayim-ayar-mudur` | 0.117.0 | Asistan: sayım satırı, ay bazlı ayar, müdürün kendi şubesindeki asistanı (müdürün telefon çubuğunda Asistan, Zayi çekmecede) |
| #584 | `madame-coco-kategoriler` | 0.117.1 | Mağaza dökümünde kategorisiz kalan ürünler kategorisine (68 → 2) |
| #585 | `mal-girisi-taslak` | 0.118.0 | Mal girişinde yarım kalan satırlar cihazda taslak (tutarsız; tekrar gönderimde eklenen satır uyarısı) |

Canlıya etkiler (birleştirme sonrası ilk gün bakılır): ücret ve ay bazlı ayar kartlarında kapsam ("bu aydan itibaren" /
"yalnız bu ay") açıkça söylenmezse asistan her zaman sorar (önceden çıplak "bu ay" ya da ay adı yeterli sayılıyordu); fatura
ödendi ve tedarikçi ödemesi kartı çift onaylı. #578 Paraşüt'ün geçmiş iade kayıtlarını toplu düzeltmez (yalnız yeni
eşitlemeler). Madame Coco'nun geçiş günü boş: AsilPOS'tan gelen günler sahip geçiş gününü girene dek "deneme" sayılır.
Başlığın tarihi sürümün çıktığı gündür. Panelde kod ve göç 22:00–03:00 (Türkiye saati) birleşmez. Önceki zincir
(#549–#572, 20 Aralık, 0.111.0) ana dalda; tablosu git geçmişinde.

**Panel zinciri ana dalda (21 Aralık):** #585 merge commit'le girdi, sürüm **0.118.0**, göç 0146 (yalnız ekleme). Vercel
dağıtımı ve sağlık denetimi birleştirmeden hemen sonra bakılır (sonuç saatli günlükte).

**Kasa ana dalda (21 Aralık):** #418–#422 tek squash'la (#422'nin başlığıyla) girdi, sürüm **0.84.0**: Uzaktan'ın mağaza
ekranları şubenin dilinde (S-08 2. dilim), denetim kaydında gün seçimi ve CSV, kapanan adisyonlarda günler arası ve tutarla
arama, mağaza stokunda biten/eksi/az kalan süzgeci ve CSV. Ayrıntı kasa deposunun `docs/KALANLAR.md`'sinde.

**Panel zinciri (22 Aralık, #586–#595; 0.124.0, göç 0147):** tek birleştirmeyle ana dala girdi; her halkanın tabanı bir
önceki halka. CI'ın adımları uçta yerelde koşuldu (tür, lint, şema, asistan bilgisi, birim, 263 veritabanı dosyası,
derleme, personel sızıntı). `tests/canli-yoklama.test.ts` yalnız Node 24'te geçer (bu Mac'in Node 22.11'inde düşer).

| PR | Dal | Sürüm | Ne |
| --- | --- | --- | --- |
| #586 | `panel-barkod-denkleri` | 0.118.1 | Okutulan barkod, aynı barkodun başka yazımıyla (UPC, 14 hane, UPC-E) kayıtlı üründe de bulunur |
| #587 | `ay-kapat-on-kontrol` | 0.119.0 | Ay kapatırken eksik işler şube şube ve ekranın bağlantısıyla |
| #588 | `odemeler-odeme-listesi` | 0.120.0 | Tedarikçi başına ödeme listesi: kopyala, paylaş |
| #589 | `magaza-stok-ozeti-indir` | 0.121.0 | Mağaza stok özeti süzgeçle tablo dosyası olarak iner |
| #590 | `as1-7-oneri-modu` | 0.122.0 | Asistan: içgörüden öneri kartı (göç 0147) |
| #591 | `form-satir-kimligi` | 0.122.1 | Mal girişi ve reçete formlarında satır kimliği |
| #592 | `panel-bagimlilik-guvenlik` | yok | unzipper 0.12.5 ve glob 14.0.6 (Dependabot) |
| #593 | `istek-sonucu-bildirimi` | 0.123.0 | Personelin isteğinin sonucu telefonuna bildirim |
| #594 | `karaoke-ters-cakisma` | 0.124.0 | Karaoke: oda doluyken gelen site rezervasyonunda uyarı |

**Sahibin 21 Aralık akşamı sözleri (bağlayıcı):**
- Asıl yönetici bütün şubeleri görür; öbür yöneticiler yalnız kendi şubelerini görür. Hesap ve ortam adımlarını sahip yapar.
- "Yönetici olarak atamayı şubenin içine yönetimden girince yapalım; şimdi yapınca genel oluyor."
- Kasada, panelde ve Uzaktan'da Türkçe ya da İngilizce kişiye bağlı seçilir.
- Mağazada iç depo ve depolar arası transfer, telefonla okutma, kasada okuyucuyla sayım ve stok çıkışı.
- Madame Coco'nun ürün adları ve renkleri tedarikçi dosyasındaki gibi kalır, çevrilmez. Ürünleri sahip canlıya yükledi.
- "Her şeyi kalan önerdiğin gibi yap, soruları kendin cevapla."

**Bitenlerin bilinen sınırları:**
- İç depolar kasanın sözleşme seviyesi 3'ünü ister: kasa güncellenmeden panelde yer seçimi ve transfer açılmaz. Gerçek
  telefonda deneme listesi `docs/BARKOD.md`'de.
- Mağaza hesaplarının görünürlüğü `docs/ROLLER.md` › Mağaza ile kafelerin ayrılığı. Bilinçli fark: yöneticinin "Tümü"sünde ve sabah
  e-postasında mağazanın kafe listesi satırı yok. Mağazanın kendi açılış ve kapanış listesini yönetici Kontrol listeleri ›
  Listeler'de şube olarak mağazayı seçerek yazar.
- Mal kabule dosyadan ekleme `docs/MAGAZA-STOK.md` §12: bilinmeyen barkod okutmadaki gibi ürününü bekler, aynı dosya ikinci kez
  eklenmez. Dosyanın tek satırı ekranda geri alınmaz; dosyanın tamamı geri alınıp düzeltilir. Yanıtı kaybolan okutma dört
  belge türünde de bir kez sayılır (testli).
- Raf ve ürün etiketi (KP-52, 0.139.0) `docs/PERAKENDE-KATALOG.md` §9.10: Ürünler'den ya da mal kabulden A4 PDF, üç boy;
  barkodsuz ürüne mağaza içi kod. Kalan: mağazanın kendi yazıcısı ve etiket kâğıdıyla deneme baskısı (üç boy, kasadaki
  okuyucuyla okutma). Rulo boyları, kendi ölçünüz ve Etiketler sayfası panelin 0.208.0'ında geldi; gerçek yazıcıda denenmedi.

**Dalga 4'ün kalanları:** panelde `yonetici-telefon-bildirimleri` (para) ve `as1-9-degerlendirme-seti` (yukarıdaki tabloda T34);
`as1-8-kalici-izin-hafiza`'nın izin yarısı (tablonun 9. satırı; hafıza yarısı 0.185.0'da). Bitenler: `mudur-ekibe-hatirlatici` (0.175.0),
`karaoke-gelmedi`
(0.176.0), `raporlar-disa-aktar` (0.177.0), `fatura-odendi-hesap-bayatligi` (0.180.1), `kontrol-hatirlatma-bildirimi` ve
`mudur-onay-haberi` (0.183.0), `icgoru-gider-sicramasi` (0.184.0), kasada `fiyat-sor` (mağazada denenecek). Her dilim başlamadan önce kodla
yeniden doğrulanır (keşif 20 Aralık kodunu gördü). L9-d (`createModel`'in bölünmesi) 1 Ocak'ta bitti (#712).

**Keşfin elediği öneriler (yapılmaz, yeniden önerilmez):** tedarikçi birleştirme (belge "birleştirme düğmesi yok" diyor,
kayıtlar geri alınamaz biçimde taşınırdı), işletme belgeleri (ruhsat, poliçe; kayıt yeri yok, sahibin tasarım kararı),
faturalar listesinin sunucu sayfalaması (ölçülmüş bir yavaşlık yok), kontrol listesinde bağlantısız kuyruk (belge
"bağlantı yoksa işaret geri döner" diyor), uyarı sesi saatlerinin şubeye ayrılması (ayar bilerek ortak). Sahibe sorulanlar
§5'te: zayi kaydını düzeltme (raf etiketi KP-52 0.139.0'da, fiyatsız hediye fişi KP-36 kasanın 0.95.0'ında geldi).

**Zincire dal ekleme (ana oturumun işi):** dal zincirin ucuna merge edilir (çakışmada `package.json`, `package-lock.json`,
`SURUM-NOTLARI.md` uçtan alınır, asistan bilgisi `npm run asistan:bilgi` ile yeniden üretilir), sürüm ve sürüm notu
yazılır, PR tabanı bir önceki halka olarak açılır, ucunda CI'ın adımları koşulur (Actions kilitliyken yerelde): `next typegen`,
`tsc`, lint, `drizzle-kit generate` ("No schema changes"), asistan bilgisi, `npm test`, `npm run test:db`, `next build`,
personel sızıntı taraması. Derleme için `node_modules` sembolik bağ olamaz (Turbopack): `cp -al` ile kopyalanır.
`tests/belgeler.test.ts`'in iki KALAN-ISLER testi sığ klonda düşer: `git fetch --unshallow`. Göç numarası zincirde
çakışırsa dalın göçü silinip zincirin ucunda yeniden üretilir. Bir halka yeni bir dosyadan kataloğu ya da maliyeti
okuyorsa sızıntı kapılarının izin listesi aynı halkada güncellenir (#562 bunu atladı, #569 kapattı).

**Bilinenler:** uzakta `izin-deneme-19ara` (ana dalla aynı) ve `magaza-tedarikci-dokumu` (#571'in ara kayıtları; testlerinde
gerçek dökümden bir satır var) dalları silinmeli; oturumun silme izni yok, sahip siler. Kasanın `e2e --only=perakende`
taraması makine yük altındayken bir kez zamanlamadan düştü, tek başına koşunca temiz. `tests/fixtures/stok-belgesi/
menu-agaci.json` kafe menü ağacını bayt bayt tutar: rolün menüsünü bilerek değiştiren dal bu fikstürü
`STOK_BELGESI_SABIT_YAZ=1` ile yeniden üretir (#583 unutmuştu, zincirde düzeltildi).

### Sıradaki (16 Aralık planı)

16 Aralık 2026'da iki deponun kalanları taranıp dalgalara ve dilimlere bölündü (plan dosyası depo dışında; aşağıdaki satır
dilimin kapsamını kısaca söyler, ayrıntı aşağıdaki kayıtlarda). Önce Kenya (Madame Coco ve ileride başka yabancı mağazalar;
şubenin profil alanı okunur, ülke ya da para birimi sabiti yazılmaz, para dönüşümü yok), sonra öbürleri. Her dilim ayrı dal
ve PR; bir dalganın panel dilimleri birbirinin üstüne zincirlenir, ana dala tek birleştirmeyle girer. Kasa dilimleri (KS, DK)
kasa deposunun `docs/KALANLAR.md`'sinde. Kodlar: K- ve N- planın tarama maddeleri, KP- Kenya planının (kasa deposu
`docs/09-KENYA-PERAKENDE.md`) görevleri, S- sahibin kararları (aşağıda).

| Dalga | Dilim | Ne | Durum |
| --- | --- | --- | --- |
| 0 | B2 | Bu dosyanın ve YAPILACAKLAR.md'nin güncellemesi (yalnız belge, sürüm yok) | yayında (#504, 17 Ara) |
| 1 | PN01 | Özellik kataloğunda bugün çalışan mağaza özellikleri "var": barkod, stok, mal kabul, sayım, iade, başka POS'tan kart; M-Pesa "işlem koduyla elle" (K-07). Varyant ve mağaza kredisi "sırada" kalır | yayında (#505 #510 ile girdi, 0.94.2) |
| 1 | PN02 | Kurulu ama henüz gün göndermemiş kasası olan şubede iş türü değişikliği de kilitli (K-04). K-01 ve K-02 P10c'de kapandı (aşağıda "Kapsam kararları") | yayında (#506 #510 ile girdi, 0.94.3) |
| 2 | PN03 | Para kaydı kilidinin genişlemesi (K-03) | düştü: P10c kapsadı (aşağıda) |
| 2 | PN04 | Kenya şubesinin dört küçük gösterim açığı: gün ayrıntısında vergi kodlu KDV satırının etiketi kodu taşır (K-14); Ayarlar › AsilPOS kartının eşleşmemiş adları seçili kapsama göre (K-15); Gelir-gider'in değersiz personel sütunu (K-16); Şube ayarları'nda "Fatura ve muhasebe bağlantısı: bağlı değil, isteğe bağlı" bilgi kartı (K-06, KP-51 b) | yayında (#507 #510 ile girdi, 0.94.4) |
| 3 | PN05 | Önceki gün iadeleri Gelir-gider ve Genel bakış'ta ciroyu ve KDV'yi düşürür; yabancı şubede KDV hariç ciro ve kâr da (K-08) | yayında (#508 #510 ile girdi, 0.94.5; kasa iade kartının açıklaması bu dalda, 0.94.8) |
| 3 | PN06 | Yabancı şubede Satışlar'ın kart komisyonu: şubenin POS oranı × kart tutarı, şubenin parasıyla (K-09) | yayında (#509 #510 ile girdi, 0.94.6) |
| 3 | PN-K | P12'nin kapsamadığı para artıkları: fotoğraf okuma isteminin para birimi, sesli okunuşta para adları, iki fark sözcüğü yardımcısının birleşmesi, elle "AsilPOS'tan doldur"un mobil parası | yayında (#510, 0.94.7, 17 Ara 08:48) |
| 4 | PN07 | Gün alımında mağazanın satış satırı kasanın gönderdiği perakende kimliğiyle aynı şubenin katalog ürününe bağlanır, Türkiye ürününe hiçbir yoldan bağlanmaz (K-11; KP-20b'nin panel payı; kasanın payı kasa #370 ile ana dalda) | yayında (#512 #521 ile girdi, 0.95.0, göç 0138; kasa iade kartı #511 0.94.8) |
| 4 | PN08 | Asistanın ve MCP bağlantısının "hazır" ekran araçları Kenya'da şubenin parasıyla, KDV hariç ciro ve kâr dahil (K-10a) | yayında (#513 #521 ile girdi, 0.95.1) |
| 5 | PN09 | Sabah ve haftalık özet Kenya'da şubenin parasıyla; haftalık özetin kasa geçmişi dahil (K-10b) | yayında (#514 #521 ile girdi, 0.95.2) |
| 5 | PN10 | İşlem kartları ve dışa aktarım dosyası Kenya'da şubenin parasıyla ya da kapalı; muhasebe paketi perakendede kapalı kalır (K-10c) | yayında (#515 #521 ile girdi, 0.95.3) |
| 6 | PN11 | Muhasebeci için aylık Excel, yabancı şube: gün gün satış, vergi koduna göre matrah ve vergi, ödeme türleri (M-Pesa ayrı), önceki gün iadeleri, stok çıkışları (KP-50; S-01, S-05) | yayında (#516 #521 ile girdi, 0.96.0) |
| 6 | PN12 | Yabancı mağazada brüt marj, perakende alış fiyatıyla (K-12a) | yayında (#520 #521 ile girdi, 0.97.0) |
| 7 | PN13 | Kaçak raporu yabancı şubede (K-13) | yayında (#521, 0.98.0, 17 Ara 20:08) |
| 7 | PN14 | Para kaydı yazan yollar şube satırını paylaşımlı kilitler: ülke kilidiyle ilk kayıt arasındaki pencere kapanır (K-05) | yayında (#519 #521 ile girdi, 0.96.3) |
| 8 | PN15 | Kenya kişisine SGK türünde belge sunucuda reddedilir; Türkiye mağazasında içe aktarmanın geri alması KRA alanını yazmaz; iki vergi sütunlu dosyada kod öncelikli; sayım onayında "ret" satırı kasanın listesiyle aynı sayılır (KP-24b); GS1 sağlama hanesi tek kopya (K-17, K-18, K-20) | yayında (#517 #521 ile girdi, 0.96.1) |
| 8 | PN16 | Ürün formunda boş KDV seçeneğinin 320 px taşması; zilde "Ödendi" ve karaoke eylemlerine para kapısı; şube seçici başka sekmede değişince yenilenir; zil eyleminde kütük bir kez okunur (K-19, K-21, K-22). Adreslerin hepsi öbür şubeye bağlıyken sabah işinin "kısmen" sayılmaması düştü: PN09 ile çelişiyor (MANTIKSIZLAR.md) | yayında (#518 #521 ile girdi, 0.96.2) |
| 10 | DP1 | Belgelerdeki Hobby dönemi anmaları (yalnız belge; §4 "Küçük artıklar") | yayında (#525 #528 ile girdi): Pro'nun sınırları 17 Ara'da Vercel belgesinden okundu (günlük 1 gün, cron dakikasında, günde 6000 dağıtım, herhangi bir eski canlıya geri alma, log drain Pro'da); sürüm yok |
| 10 | DP2 | Vergi takviminde KDV-2 yalnız tevkifatlı alış ya da yurt dışı hizmeti olan ayda | yayında (#526 #528 ile girdi, 0.101.1): boolean yerine ay kümesi (bu ay ve sonrası kayıtlı fatura ve yürürlükteki yurt dışı sabit giderden); öbür satırlar ve kartlar aynı |
| 10 | DP3 | Bağsız iki boylu üründe tek boyun adı değişince yeni kalem şube üyeliğini devralır, o boy kasa menüsünden düşmez (§4 satır 11b) | yayında (#527 #528 ile girdi, 0.101.2): yeni kalem eski kalemin şube satırlarını, "menüden kaldırıldı" durumunu, KDV oranını, hizmet bayrağını ve görselini devralır; fiyat satırları ve öbür boy aynı; DB testi `tests/boy-sube-uyeligi-db.test.ts` |
| 10 | DP4 | Paraşüt'te başı silinmiş eski söz notta kesik kalmaz | yayında (#528, 0.101.3, 17 Ara 21:37): yeni bekleyen söz yazılırken eski sözden kalan parça panelin yazdığının harfi harfine sonuysa çıkar (baş ya da kapalı dönem sözünden kesik); değişenlerin içinden kesik, sahibin sözü ya da satır sonu taşıyan parça kalır; söz yardımcıları `pending-note.ts`'e taşındı |
| 11 | DP5 | P6a: fatura kategorileri tablodan, Ayarlar'da düzenlenir; kodda ve belgede kişi adı değil rol ("ortak hesabı"); göçlü | yayında (#530 #535 ile girdi, 0.102.0, 18 Ara 09:41), iki kez bağımsız incelendi; göç 0141: liste `invoice_categories`'te, kayıtlardaki değer değişmeyen anahtar, ekrandaki ad ayrı alan; tohum göçten önceki listenin aynısı, rakamlar ve çıktılar aynı. Kararlar aşağıda ("DP5 kararları") |
| 11 | DP5-b | Çalışma kitabı, "Aylık Alımlar": kafe dışı satırın SUMIFS ölçütü satırın etiketine ("Karaoke box (kafe dışı, TOPLAM'a girmez)") bakıyor, Faturalar sayfasında yalnız ad var; dosya yeniden hesaplanınca o satır 0 olur. DP5'ten önce de böyleydi; TOPLAM ve Mal maliyeti etkilenmez. Ölçüt etiketten ayrılır; dosya ve altın karşılığı değişir | yayında (#553, 0.105.14, 20 Ara) |
| 11 | DP6 | P6b: hammadde kategorileri ve sayım grupları tablodan, Ayarlar'da düzenlenir; göçlü | yayında (#532 #535 ile girdi, 0.104.0, 18 Ara 09:41), bir kez bağımsız incelendi: 9 bulgunun 8'i doğrulandı ve düzeltildi; düzeltme ayrıca incelenmedi. Göç 0142: `ingredient_categories` ve `count_groups`, malzemedeki değer değişmeyen anahtar; tohum koddaki listelerin aynısı, rakamlar ve çıktılar aynı. Kararlar aşağıda ("DP6 kararları") |
| 11 | DP7 | P6c: sabit giderin "Para nereye gitti?" grubu ve stopaj tahmini kalem kartında seçilir | yayında (#533 #535 ile girdi, 0.105.0, 18 Ara 09:41), bir kez bağımsız incelendi: 6 bulgunun 6'sı doğrulandı ve düzeltildi; düzeltme ayrıca incelenmedi. Göç 0143: `fixed_expenses`'e iki boş sütun (`panel_group`, `rent_stopaj_item`), göç doldurmaz; boş kalem bugünkü gibi adından, pencere addan önerir ve kaydeder; kapatılan kira stopajı anahtarı yerinde kalır, "değil" yazılır; rakamlar ve çıktılar aynı; yalnız Genel bakış balonundaki grup açıklaması "grubu seçilmedikçe" der ve seçimin yerini söyler (çalışma kitabı ve dışa aktarım eski cümlede, aşağıda). "Stopaj tahmini" kira stopajının çift sayım uyarısıdır (stopaj profili 27 Kasım'dan beri kartta). Kararlar aşağıda ("DP7 kararları") |
| 11 | DP8 | Tasarım kiti: sayfa kodunda elle yazılmış köşe sınıfları, birinci yarı | yayında (#534 #535 ile girdi, 0.105.1, 18 Ara 09:41), iki açıdan bağımsız incelendi: 5 bulgunun 3'ü doğrulandı (bağlı şubenin alıcı kutusu geri alındı, sürüm notu Onaylar'ı da sayar, dal DP7'nin ucuna dizilir), 1'i çürütüldü (kuyu rolü), 1'i önceden var (DP9'a). Kasa ve Gelir-gider'de 22 sınıf kitin belirtecine (TASARIM.md §1 "Köşe": kutu `rounded-card` 20, tek satırlık kontrol `rounded-full` 2); görsel farkı yalnız köşelerde. 7 sınıf bırakıldı: kitte karşılığı olmayan 6'sı (Gelir-gider tablosunun ve telefon görünümünün hücreleri, kasadan çıkışın küçük resmi) ve Kasa ayarlarında bağlı şubenin alıcı kutusu (hemen üstündeki ToggleRow'la eş kutu). Raporlar'da hedef sınıf yok (iki kart kitin `rounded-3xl`'inde). Kitin kendi Well, FloatingBar, ToggleRow ve Notice'i aynı rolde hâlâ 16 / 12 px; alıcı kutusu ToggleRow ile birlikte: DP9'a |
| 11 | DP9a | Köşelerin kalanı, kitin bileşenleri: Well, FloatingBar, ToggleRow ve Notice 16 / 12 px'ten belirtece; Kasa ayarlarında bağlı şubenin alıcı kutusu ToggleRow ile birlikte (DP8'de bilerek `rounded-2xl` bırakıldı). Gelir-gider'in telefondaki ay çubuğu 24 px. Aynı ay özetinde ciro düğmesinin odak halkası üstteki "Ciro (KDV hariç)" etiketinin üstünden geçiyordu (DP8'den önce de vardı) | yayında (#535, 0.105.2, 18 Ara 09:41), bir kez bağımsız incelendi: doğrulanan 6 bulgu düzeltildi, düzeltme ayrıca incelenmedi. 9 dosyada 15 köşe sınıfı `rounded-card`: kitin dört bileşeni, Notice'in katlanır özeti, alıcı kutusu ve ToggleRow'un aynı kaptaki eş kutuları (Şube ve Paraşüt sayfasının Paraşüt kartı, "Bu cihazda uyarılar", uyarı sesleri); yapı aynı. Karar (sahip adına koordinatör): Notice'in sm ve md kökü `rounded-card` kalır; tek satırlık sm (36 px) tam hap, md (40 px) hapa yakın görünür, tonlu zemin, ikon ve geniş kutu onu düğmeden ve rozetten ayırır; geri dönmek `notice.tsx`'te iki yerde, kök ve katlanır özet birlikte (TASARIM §4 Uyarılar). "24 px" ay düğmesinin genişliği diye okundu (12 × 44 px tek satıra sığmaz; yükseklik 53 px): yıl şeridi kuyunun yan payına 6 px taşar (kuyunun başlığıyla aynı hizada değil, bilerek), düğme 375 px'te 23,25 → 24,25, 390'da 24,5 → 25,5 px; 360'ta 23, 320'de 19,67 px, oralarda 44 px'lik eşdeğeri yapışkan ay seçicisi (TASARIM §6 istisnası). Ciro düğmesinin 44 px dokunma alanı `-my-2` yerine görünmez kenarla; halka etikete 12 px giriyordu, artık 0. Sunucu çiziminde metin ve yapı aynı. Tarayıcıda (başsız Chrome; 9 sahne, 86 çift; taban, dal ve tabanın ikinci çekimi, aynı betikle) her öğenin kutusu aynı, kutusu değişen yalnız şerit ve ciro düğmesi. Farklı 642.384 pikselin 310.299'u köşelerde, 312.349'u şerit ve ciro düğmesinde, 16.246'sı sürüm satırında; dışarıda 3.490 piksel (406'sı 3/255'i aşıyor, en büyük 63/255): 2.882'si en çok 3/255'lik kenar yumuşatma, 471'i svg ve yuvarlak kenarlarda kenar yumuşatma, 104'ü gölge, 33'ü yarı saydam yapışkan çubuk, açıklanamayan 0. Tabanın iki çekimi arasında kod değişmeden 86 çiftin 19'unda 1.375 piksel farklı (197'si 3/255'i aşıyor, en büyük 55/255) |
| 11 | DP9b | Köşelerin kalanı, Ödemeler (Nakit planı dahil) ile panel asistanı ve sesli asistan (`src/app/panel/hatirlaticilar`, `src/components/panel/assistant`) | yayında (#536, 0.105.3, 18 Ara 13:54), bir kez bağımsız incelendi: 16 bulgunun 12'si bu dalda düzeltildi (dalın getirdiği 9 bulgunun 8'i, tabandan kalan 7 bulgunun 4'ü; kalan 4'ü aşağıda: DP9c satırı, "Köşe 3xl" ve "Asistan sekmeleri"), düzeltme ayrıca incelenmedi. Kural `docs/TASARIM.md` §1 "Köşe rolü"nde (bu PR'da yazıldı): kutu `rounded-card`, tek satırlık kontrol `rounded-full`, kitte karşılığı olmayan kalır, 44 px'ten alçak, ikonsuz, tek satırlık bilgi kutusu kendi köşesinde kalır (kart belirteci onu hapa çevirir, düğmeye benzetir; ikonlu tonlu Notice istisnası §4'te), aynı kaptaki eşler aynı köşede, çizgiyle ayrılan satırlar köşesiz. Tabanda 18 dosyada 85 satır; örüntüde 68 sınıf değişti: 41'i `rounded-card` (32 `rounded-2xl`, 9 `rounded-xl`; kartlar, özet karoları, katlanır kutular, listeler, seçim karoları, masaüstü açılır menüsü, soru bloğu, yazı alanı, onay ve belge kartı), 24'ü `rounded-full` (18 `rounded-xl`, 6 `rounded-lg`; alt sayfanın Geri ve Kapat'ı, süzgeç çipi, asistanın düğmeleri, sekmeleri, tutar alanı ve kategori seçimi), Bütün hatırlatıcılar'ın telefondaki Düzenle / Sil IconButton'larında çağıranın `rounded-xl`'i silindi (2; `tailwind-merge` kitin hapını atıyordu), sohbet geçmişinin satırı çizgili listede köşesiz (1; odak halkası içte). Örüntü dışı, aynı klasörde: ödeme kartının "…" ve Ödedim düğmelerinden (Genel bakış dahil) `sm:pointer-fine:rounded-[10px]` silindi, Kopyala ve Yeniden sor `rounded-md` → `rounded-full`. Masaüstünde belge önizlemenin iki "… kartı hazırla" düğmesi 166 px'e sığmayıp iki satırlık hap oluyordu: ızgara `lg:grid-cols-1`, düğmeler alt alta, 1280'de 340 × 44 px tek satır (telefonda 322 × 48, değişmedi). 17 sınıf kaldı: takvimin gün hücresi, 28 ve 40 px ikon karoları, DateTile md (`overflow-hidden`), eylem menüsünün satırları (telefondaki alt sayfa ve masaüstü menüsü), sesli asistanın 20 px araç satırı, dört küçük resim ve küçük tek satır kutular: kod bloğu, KVKK kutusu, kapı mesajı, sesli asistanın hata kutusu (`rounded-xl`), onay kartında "Asistanın notu" ve eşi "Para etkisi" (`rounded-lg`). Karar (koordinatör): zil ikonlu bilgi notu (`reminder-sheet.tsx:537`, 40 px) ve "Henüz gönderim yok" (`notifications-section.tsx:472`) kart kalır; ikincisi tarayıcıda 43,5 px ölçüldü, kuralın sınırında. Değişen hiçbir öğe çağıranın className'iyle birleşmiyor; `cn` yapılandırması değişmedi. İki test (`asistan-okuma`, `asistan-netlestirme`) sınıfı birebir aradığı için yeni sınıfla, aynı sıkılıkta; ikincisinin yorumu düzeltildi. Sunucu çiziminde 4 veri durumunda durum başına 329 çizim (asistan bileşenleri doğrudan çizildi; durum başına 44, ilk durumda 48 çizim iki tarafta aynı hatayla düşüyor): 290'ı bayt bayt aynı; Ayarlar'ın 4 çizimi yalnız sürüm satırında ve ortamdan gelen veritabanı doluluk çubuğunun genişliğinde ayrışıyor, kabul'de tüm şubeler Ayarlar'ında üç `<time>` değeri de (kurulum saati; "Son işlem" dakikası ayrı dakikaya düşerse o da); bunlar iki tarafta da yok sayıldı. Kalan 35 çizimde fark yalnız class'ta (152 köşe sınıfı yerinde, 10 IconButton, 49 "…" / Ödedim, 2 sohbet geçmişi satırı, 3 belge ızgarası); class dışında HTML aynı. Tarayıcıda (başsız Chrome; 30 sahne, 236 çift; taban, dal ve tabanın ikinci çekimi aynı betikle; yeni sahneler belge önizleme, sesli asistanın hata kutusu, "Fiş eklendi" ve Durdur, Marina'nın E-posta bildirimleri, formda "Her ayın son günü", Genel bakış) düzen farkı 0; kutusu değişen tek yer masaüstünde belge kartı (hedef). Ölçü: belge kartının iki düğmesi 1280'de tabanda 166 × 44 px iki satır, dalda 340 × 44 px tek satır; telefonda ikisinde de 48 px tek satır. Farklı 2.546.387 pikselin 2.421.976'sı köşelerde, 105.435'i belge kartında; dışarıda 18.976 (390'ı 3/255'i aşıyor, en büyük 61/255): 17.637'si en çok 3/255'lik kenar yumuşatma, 142'si şekil ve yazı kenarında, 1.141'i gölge, 56'sı yarı saydam yapışkan çubuk, açıklanamayan 0. Tabanın iki çekimi arasında kod değişmeden 236 çiftin 56'sında fark: 55'inde 9.945 piksel (480'i 3/255'i aşıyor, en büyük 61/255; kenar yumuşatma, gölge, yarı saydam çubuk); birinde (asistan, 1280 açık) ikinci çekimde kapı mesajı yerine açık yazı alanı göründü (10 öğe fazla, 32.858 piksel; kod aynı, büyük olasılıkla asistanın durum yanıtı çekimden sonra geldi; taban ve dal çekimlerinin ikisinde de kapı mesajı var). Ekranda görülmeyen (yalnız kodda, aynı rolde sınıf değişimi; 9 sınıf): şubenin İşletme geneli borç kutusu ve başlığı (`branch-area.tsx:39-40`), Nakit planı'nda açık haftanın İşletme geneli kutusu (`cash-plan-client.tsx:395`), hesaptaki ödemeyle karşılananlar kutusu ve başlığı (`reminders-client.tsx:558-559`), takvimin öngörülen dönem satırı (`calendar-view.tsx:167`), kaydırınca görünen "Ödendi" zemini (`payment-ui.tsx:650`), sesli görüşme sürerkenki iki düğme (`sesli-asistan.tsx:454`, `477`) |
| 11 | DP9c | Köşelerin kalanı, sekiz bölüm: Ürünler, Tedarikçiler, Faturalar, Hammaddeler, Reçete defteri, Sayım, Zayi & ikram ve Siparişler (`src/app/panel` altında `urunler`, `tedarikciler`, `faturalar`, `hammaddeler`, `receteler`, `sayim`, `zayi`, `siparisler`) | #540 (DP9c) birleşti (18 Aralık 2026 15:15), yayında (0.105.5); bağımsız inceleme koordinasyonda. Kural `docs/TASARIM.md` §1 "Köşe rolü" (belge değişmedi). Tabanda 47 dosyada 125 satır (92 `rounded-2xl`, 24 `rounded-xl`, 9 `rounded-lg`; yön sınıfı yok); 42 dosyada 93 sınıf değişti. 82'si `rounded-card` (78 `rounded-2xl`, 4 `rounded-xl`): kartlar, liste ve bilgi kutuları, alan kuyuları, katlanır kutular, sipariş ve masa çağrısı kartları, pencerelerdeki onay kutulu tonlu bloklar ve ürün sihirbazında "Sitedeki bilgiler" (`urunler/new-product.tsx:559`; ToggleRow'un eşi, tabandan kalan 16 px). 7'si `rounded-full` (5 `rounded-xl`, 2 `rounded-lg`): süzgeç sayfasının Kapat'ı (`urunler/filter-sheet.tsx:192`), reçetede "Malzeme ekle" (`urunler/[id]/recipe-editor.tsx:1053`), toplu fiyat önizlemesinde yeni fiyat düğmesi (`urunler/fiyatlar/bulk-editor.tsx:799`), Sayım'da telefonun grup süzgeci ve üstündeki görünmez seçim (`sayim/stock-form.tsx:1185`, `1194`), yüzen çubukta "Sıradaki" (`sayim/stock-form.tsx:2411`), sipariş satırında reçete bağlantısı (`siparisler/orders-board.tsx:414`). 4 köşe silindi: çizgiyle ayrılan liste satırlarında zemini ve halkası olmayan katmanın köşesi (`urunler/products-table.tsx:421` `after:rounded-2xl`, `hammaddeler/ingredients-client.tsx:289` `after:rounded-xl`, `tedarikciler/suppliers-client.tsx:416` ve `faturalar/invoices-client.tsx:1115` `rounded-xl`; ekranda fark yok, odak halkası köşesiz `before` katmanında). 32 satır kaldı (19 dosya): ikon karoları ve küçük resimler (`faturalar/document-sheet.tsx` 283, 305, 322, 333, 400; `faturalar/cash-out-invoices.tsx` 197, 260, 266; `urunler/[id]/menu-card.tsx:513`; `urunler/[id]/recipe-editor.tsx:1642`), seçenek satırları (`urunler/site-link-dialog.tsx:246`, `receteler/ingredient-picker.tsx:233`), ay şeridinin hücresi (`sayim/stock-form.tsx:442`), kitin Skeleton'ına ve Badge'ine verilen köşe (`urunler/[id]/page.tsx` 83, 97; `zayi/waste-board.tsx:438`), 44 px'ten alçak tek satırlık küçük kutular (`urunler/fiyatlar/price-history.tsx` 196, 233, 257; `tedarikciler/cari-payment-dialog.tsx` 496, 527, 589; `tedarikciler/[cari]/link-dialog.tsx` 294, 306; `tedarikciler/[cari]/allocation-dialog.tsx:219`; `faturalar/invoice-dialog.tsx:478`; `hammaddeler/ingredients-client.tsx` 1408, 1583; `hammaddeler/supplier-prices.tsx:172`; `receteler/my-requests.tsx:104`) ve kapalıyken 40 px, ikonsuz iki açılır kutu (`urunler/site/site-menu-matching.tsx:670`, `receteler/recipe-lines.tsx:246`; KVKK kutusu emsali). Sınır kararları (yazarın, koordinatör bakar): "Reçeteyi yazmak için önce boy seçin" (`receteler/new-product-sheet.tsx:277`, `py-3 text-[13px]`, hesapla 43,5 px) DP9b'deki "Henüz gönderim yok" kararıyla kart; sipariş kartında müşteri notu (`siparisler/orders-board.tsx:391`; ikonlu, tonlu, tek satırda 36 px) Notice sm gibi kart; "Sıradaki" ikon üstünde tek satır yazıyla 58 × 44 px, yanındaki IconButton ve Kaydet gibi hap. Değişen hiçbir öğe çağıranın `rounded-…` sınıfıyla birleşmiyor; `cn` yapılandırması değişmedi. `tests/uyari-goc.test.ts` izin listesinin altı dizesinde yalnız sınıf adı güncellendi (testin tabandaki hali yeni kaynakta tam bu altı dizede düşüyor: 12 testin 2'si); `tests/fixtures` değişmedi. Sunucu çiziminde 4 veri durumunda durum başına 420 çizim (DP9b'nin sayfalarına kapsamdaki alt sayfalar eklendi: ürün sayfası, Kasada, Site menüsü, sekiz tedarikçi sayfası, ay seçili Sayım, Mal girişi, Geçmiş dönem; durum başına 69, ilk durumda 73 çizim iki tarafta aynı yönlendirmeyle düşüyor): 374'ü bayt bayt aynı (kabul'de 373); Ayarlar'ın 4 çizimi (kabul'de 5) yalnız ortamdan gelen veritabanı doluluk çubuğunun genişliğinde, kabul'de kurulum saatlerinde de ayrışıyor (iki tarafta yok sayıldı); 42 çizimde fark yalnız class'ta (82 öznitelikte köşe yerinde değişti, 358 öznitelikte satır köşesi silindi); class dışında HTML aynı. Tarayıcıda (başsız Chrome, açık tema, yalnız dal; tutumlu düzende taban çekilmedi, piksel karşılaştırması yok) 39 sahne: 15 sayfa 1280 ve 390 px'te, telefonda Ürünler'in süzgeç sayfası ve 8 pencere (iki tedarikçide Ödeme ekle, Borç ekle, Düzenle; fatura; hammadde). 93 değişikliğin 27'si ölçüldü: 18 kutu 18 px köşeli, en alçağı 44 px (`py-3 text-sm`, tek satır); yedi kontrolün beşi 44 px yüksek, tek satır, hap (Kapat 44 × 44; "Malzeme ekle" 1280'de 544 × 44, 390'da 334 × 44; grup süzgeci ve seçimi 44 × 44; "Sıradaki" 58 × 44); silinen dört köşe 0 px. Ekranda görülmeyen 66 değişiklik (64 kutu, 2 kontrol: toplu fiyatın yeni fiyat düğmesi ve sipariş satırının reçete bağlantısı) adıyla PR açıklamasında ve devir klasöründe (`dp9c/gorulen.txt`): açılmayan pencereler, açılan pencerede oluşmayan durumlar ve deneme verisinde çıkmayan kutular; rolleri koddan okundu |
| 11 | DP9d | Köşelerin kalanı, hesap ve yönetim: Ayarlar (Asistan görüşmeleri dahil), Paraşüt, Hesabım, Kullanıcılar, Şubeler, Yönetim konsolu ve konsolun sihirbazları (`src/app/panel` altında `ayarlar`, `parasut`, `hesap`, `kullanicilar`, `subeler`; `src/app/yonetim`; `src/components` altında `konsol-sihirbaz`, `sube-sihirbazi`, `sube-ekleme`, `sube-islemleri`). Paraşüt'ün Bağlantı kartında tabandan kalan iki köşe kusuru birlikte (`parasut/connection-card.tsx:109`, `218-219`) | #541 (DP9d) birleşti (18 Aralık 2026 16:18), yayında (0.105.6). Kural `docs/TASARIM.md` §1 "Köşe rolü" (belge değişmedi). Tabanda 52 dosyada 117 satır (90 `rounded-2xl`, 14 `rounded-xl`, 12 `rounded-lg`, 1 `focus:rounded-xl`; yön sınıfı yok); 41 dosyada 91 sınıf değişti. 89'u `rounded-card` (86 `rounded-2xl`, 2 `rounded-lg`, 1 `rounded-xl`): kartlar, liste ve bilgi kutuları, kuyular, katlanır kutular ve özetleri, seçim kartları, alan grupları, konsolun karoları ve karo iskeleti. 2'si `rounded-full`: giriş bilgilerini gösteren pencerede satırdaki ikonlu Kopyala düğmesi (`kullanicilar/access-sheet.tsx:46`; köşe üzerine gelince ve odakta görünür) ve konsolun "İçeriğe geç" bağlantısı (`yonetim/(konsol)/layout.tsx:34`, `focus:rounded-xl` yerine `focus:rounded-full`; panelin kabuğundaki eşi gibi). Silinen köşe yok. Tabandan kalan iki kusur giderildi: Paraşüt'ün Bağlantı kartında bağlı şubenin durum kutusu (`parasut/connection-card.tsx:109`) ve "Nasıl alınır?" açılırı ile özeti (`218`, `219`) 16 px'ten 18 px'e, yanlarındaki kutularla eş. Kapsamda 26 satır kaldı (18 dosya). 14'ü bilerek (10 dosya): kod blokları ve 44 px'ten alçak tek satırlık küçük kutular (`ayarlar/errors-card.tsx:64`, yığın izi; `hesap/connections.tsx:113` ve `parasut/connection-card.tsx:199`, 35,5 px yatay kayan adres; `hesap/two-factor.tsx:364`, kurtarma kodu hücresi; `konsol-sihirbaz/kasa-tasi.tsx:338`), küçük resim (`hesap/two-factor.tsx:266`, QR), menü ve liste satırları (`ayarlar/page.tsx:129`, `parasut/ingredient-combobox.tsx:178`, `parasut/parasut-client.tsx:1968`, `yonetim/(konsol)/sekmeler.tsx` 48, 72), iki adımlı doğrulamanın anahtar alanı ile içindeki Kopyala (`hesap/two-factor.tsx` 423, 438) ve konsolun marka bağlantısı (`yonetim/(konsol)/layout.tsx:42`). 12'si kapsam dışı (8 dosya): giriş ekranları (`src/app/giris` altında `auth-ui.tsx` 19, 76; `login-form.tsx` 173, 261; `page.tsx:19`; `iki-adim/page.tsx:27`; `iki-adim/setup.tsx` 134, 136, 188; `src/app/yonetim` altında `giris/page.tsx:24`, `giris/giris-form.tsx:51`, `parola/kurtarma-formu.tsx:33`) kitin kartını kullanmıyor, kendi dili var (`giris/auth-ui.tsx`: 24 px `rounded-3xl` kart, 56 px yüksek ve 8 px köşeli çerçeveli alanlar, sabit renkler, kendi koyu kapsamı); köşeleri ayrı karar (aşağıda "Köşe 3xl" ile birlikte). Konsolun sayfaları (`yonetim/(konsol)`) kitin kartlarını kullandığı için kapsamda. Sınır kararları (yazarın, koordinatör bakar): (1) "Henüz sayım girilmiş ay yok" (`ayarlar/stock-valuation.tsx:179`) ve "Henüz kural yok" (`parasut/parasut-client.tsx:1949`), `py-3 text-[13px]`: 1280'de tek satır 43,5 px, 390'da 63 ve 82,5 px ölçüldü; DP9b'deki "Henüz gönderim yok" kararıyla kart, ikisi de tablo ya da liste kutusunun yerine çıkıyor. (2) Kurulum bağlantısının kod kuyusu: pencerede (`sube-ekleme/sube-ekleme-client.tsx:656`) 464 × 58,3 px, iki satır, üstündeki bilgi listesiyle eş: kart; sihirbazda (`konsol-sihirbaz/kasa-tasi.tsx:338`) 928 px'lik adımda 86 harflik bağlantı tek satıra sığıyor (ölçülen genişlik 619 px), kutu hesapla 41 px: `rounded-lg` kaldı (kart belirteci hapa çevirir, hemen üstündeki e-posta alanına benzetir). (3) Tam 44 px olanlar kart: "Henüz kapalı ay yok" (`ayarlar/period-client.tsx:159`, 44 ve 84 px ölçüldü), AsilPOS bağlantısı kartında "Menünün kaynağı" (`sube-islemleri/kasa-anahtari.tsx:155`, `py-3 text-sm`, üstündeki kutunun eşi; görülmedi, hesapla), kapalıyken 44 px katlanır kutular (`ayarlar/asistan-card.tsx:122`, `yonetim/(konsol)/yoneticiler/eposta-karti.tsx:47`). (4) Anahtar alanı (`hesap/two-factor.tsx:423`) alan rolünde ama anahtar telefonda iki satıra iniyor (`break-all`): hap olamaz, iç düğmesiyle eş merkezli 12 / 8 px kaldı. (5) Konsolun marka bağlantısı (`yonetim/(konsol)/layout.tsx:42`; köşe yalnız odak halkasında) `rounded-xl` kaldı; panelin kenar çubuğundaki eşi (`src/components/panel/sidebar.tsx:216`) `rounded-full`: karar koordinatörde. Değişen hiçbir öğe çağıranın `rounded-…` sınıfıyla birleşmiyor (`cn` içindeki altı değişikliğe tek tek bakıldı); `cn` yapılandırması değişmedi. `tests/uyari-goc.test.ts` izin listesinin bir dizesinde yalnız sınıf adı güncellendi; `tests/fixtures` değişmedi. Sunucu çiziminde 4 veri durumunda durum başına 328 çizim (DP9b'nin panel sayfaları, Asistan görüşmeleri ve konsol: 14 sayfa, kabuk ve 4 parça; durum başına 44, ilk durumda 49 çizim iki tarafta aynı yönlendirmeyle düşüyor): 291'i bayt bayt aynı (ilk durumda 295); 37 çizimde (ilk durumda 33) fark yalnız class'ta (durum başına 184 ile 206 arası öznitelikte köşe yerinde değişti), class dışında HTML aynı. Bu çizimlerin 4'ünde (verili) veritabanı doluluk çubuğunun genişliği, 1'inde (kabul) bir `<time>` saati ortamdan ayrışıyor; iki tarafta yok sayıldı. Koşu `kasa-tasi.tsx:338` geri alınmadan önceki uçta yapıldı; o satır sunucu çizimine girmiyor (gönderimden sonra oluşan istemci durumu). Tarayıcıda (başsız Chrome, açık tema, yalnız dal; tutumlu düzende taban çekilmedi, piksel karşılaştırması yok) 66 sahne: 25 sayfa 1280 ve 390 px'te, 16 pencere, odak ve eylem sahnesi (Kullanıcı ekle, Kullanıcıyı düzenle, parola sıfırlama bağlantısı, şubeyi düzenle, Yedeği indir, "Hammadde değil", konsolda Yönetici ekle, Hızlı ekle, kasa kurulumu ve "İçeriğe geç" odağı). 91 değişikliğin 50'si ölçüldü: 48 kutu 18 px köşeli, en alçakları 43,5 px (yukarıdaki iki kutu) ve 44 px; iki kontrol 44 px yüksek ve hap (Kopyala 44 × 44, yalnız ikon; "İçeriğe geç" 104,4 × 44, tek satır; ikisi de 1280 ve 390'da). 8'i yalnız sunucu çiziminde görüldü (sınıf çizildi, ölçülmedi), 33'ü görülmedi; 41'i adıyla ve nedeniyle PR açıklamasında ve devir klasöründe (`dp9d/gorulen.txt`): deneme verisinde ve anahtarsız ortamda çıkmayan kutular, sihirbazların sonraki adımları, seçilmeyen davet kipi; rolleri koddan okundu |
| 11 | DP9e | Köşelerin kalanı, ortak bileşenler: panelin bileşenleri (`src/components/panel`, asistan dahil), kit (`src/components/ui`), `src/components/konsol-sihirbaz`, `src/components/brand.tsx`; konsolun marka bağlantısı (`yonetim/(konsol)/layout.tsx:42`, DP9d'nin açık bıraktığı karar) | #542 (DP9e) birleşti (18 Aralık 2026 17:44), yayında (0.105.7). Kural `docs/TASARIM.md` §1 "Köşe rolü" (belge değişmedi). Tabanda kapsamda 30 dosyada 61 satır (layout.tsx dahil); 15 dosyada 28 sınıf değişti: 19 `rounded-card` (Özet kutusu ve katlanır Özet'i ile başlığı `ui/wizard.tsx` 213, 223, 224; süzgeç seçenek listesi `ui/mobile-filters.tsx:97`; döküm bölümü `ui/stat-breakdown.tsx:131`; kontrol listesi, reçete farkı, fotoğraf kuyusu, bildirim menüsünün ikonlu okunamadı uyarısı, şirket tipi karoları, e-fatura öneri kutusu, belge tarayıcının iki bölmesi `sm:rounded-card`, hatırlatma kartı ve "Ses çalıyor" kutusu, karaoke şeridi), 8 `rounded-full` (parola alanının Göster/Gizle düğmesi `ui/password-input.tsx:364`; "Değişmeyen satırları göster"; bildirim menüsünün iki alt bağlantısı; paletin temizle düğmesi ve kategori çipleri; karaoke şeridinin iki düğmesi; konsolun marka bağlantısı), 1 `rounded-modal` (⌘K paleti, `command-palette.tsx:318`: perdeli `role=dialog`, kitin Dialog'u gibi 22 px; sınır kararı). Kit etkisi: WizardSummary 4 ekran (Kullanıcı ekle, Yeni ürün, tedarikçi kartı, şube açma), ChoiceList 6, StatBreakdown 11, PasswordInput 11 (giriş ve davet ekranları kendi `toggleClassName`'iyle zaten hap: `cn` çıktısı aynı). Bilerek bırakılan 35 satır (24 dosya): ikon karoları (`brand.tsx:38` LafTile, `ui/icon-tile.tsx:43`, `error-view.tsx:39`, bildirim ve palet satırlarının karoları), küçük resimler, menü satırları (bildirim, palet sonuçları ve "+n sonuç daha"), ipucu ve terim balonları (`ui/info-tip.tsx:141`, `ui/terim.tsx:125`; tek satırda 34 px), adım şeridinin adım düğmesi (`ui/wizard.tsx:142`; 40–44 px, köşe yalnız odakta), döküm toplam satırı (`ui/stat-breakdown.tsx:204`; tek satır 40 px, ikonsuz), tema seçiminin izi (`theme-choice.tsx:56`; içindeki parçalar örüntü dışı `rounded-[10px]`), kamera altbilgisinin iki satırlık iki düğmesi, palette "Aç ↵" tuş ipucu, hatırlatma satırının açma düğmesi, Skeleton (`ui/misc.tsx:10`, DP-TM), DP9b'nin asistandaki 11 kararı ve DP9d'nin `kasa-tasi.tsx:338` kararı. Sunucu çiziminde 4 veri durumunda durum başına 332 çizim (DP9d'ninkiler ve yönetici dört kapsamda panelin kabuğu): 303'ü (ilk durumda 304) bayt bayt aynı, 29'unda (ilk durumda 28) fark yalnız class'ta (durum başına 89–90 öznitelik: 35 `rounded-2xl` → `rounded-card`, 54–55 `rounded-xl` → `rounded-full`), class dışında HTML aynı; sürüm satırı ve doluluk çubuğu ortamdan ayrışıyor. Tarayıcıda (başsız Chrome, açık tema, yalnız dal) 19 sahne 1280 ve 390 px'te: 28 değişikliğin 12'si ölçüldü (kutular 18 px, kontroller hap, palet 22 px; konsolun marka bağlantısı 154,5 × 44 px, odakta hap), sınır kararı olarak bırakılanların 5'i ölçüldü (toplam satırı 40 px, adım düğmesi 40–44 px). 16 değişiklik deneme verisinde çıkmadı (kontrol listesi, reçete farkı, fotoğraf penceresi, okunamadı uyarısı, öneri kutusu, belge tarayıcı, hatırlatma ve karaoke uyarıları); dökümü devir klasöründe `dp9e/gorulen.txt` |
| 11 | DP9f | Köşelerin kalanı, sayfalar: `src/app/panel` altında önceki dilimlerin almadığı klasörler (`magaza` hariç): Genel bakış (`page.tsx`, `ay-sonu-card`, `dashboard-*`, `icgoruler-card`), `analiz`, `bugun`, `gelir-gider`, `giderler`, `harcamalar`, `hatirlaticilarim`, `karaoke`, `kasa`, `komisyonlar`, `kontrol`, `onaylar`, `personel`, `satislar`, `tutarlilik`, `vardiya`, `yardim` | #543 (DP9f) birleşti (18 Aralık 2026 18:48), yayında (0.105.8, ana dal 7536a052); yerel CI (Actions kilitli) PR'da. Kural `docs/TASARIM.md` §1 "Köşe rolü" (belge değişmedi). Tabanda kapsamda 46 dosyada 112 satır (önceki dilimlerin klasörlerinde kalan 48 satırın hepsi o PR'ların bilerek bırakılanları; yeniden açılmadı). 39 dosyada 77 sınıf değişti: 66 `rounded-card` (kartlar, liste ve bilgi kutuları, kuyular, açılır kutular ve özetleri, telefonda seçenek karoları `giderler/history-ui.tsx:31` `max-sm:rounded-card`, Hatırlatıcılarım'ın eylem menüsü), 9 `rounded-full` ("daha fazla" düğmeleri `dashboard-alerts.tsx:109` ve `icgoruler-card.tsx:140`, madde türü seçimi `kontrol/duzenle/[id]/template-editor.tsx:348`, yapıldı hapı `kontrol/[id]/run-form.tsx:456`, dosya seçme alanı `personel/belgeler/docs-board.tsx:365`, dört ikon düğmesi ve bağlantısı), 2 köşe silindi (Bugün'ün çizgili şube satırları `bugun/today-branches.tsx` 45, 61). Disclosure'ın iki başlık sınıfı (`giderler/history-ui.tsx` 214, 215) birlikte `rounded-card`: karo kipinde `cn` ikisini de tutar, köşe aynı. Bilerek bırakılan 35 satır (24 dosya): ikon karoları, küçük resimler, tablo ve takvim hücreleri (Gelir-gider ızgarası ve ay görünümünün tutar hücresi, vardiya gün şeridi ve harf hücreleri, komisyon oran hücreleri, satışlardaki sayı hücresi), menü satırları, tek satırken alçak kalan iki liste (`giderler/history-ui.tsx:308` kalem penceresinde tek dönemli geçmiş 38 px; `harcamalar/monthly-expenses.tsx:628` boşken tek satır 40 px; ölçüldü), zeminsiz başlık ve bağlantılar (köşe yalnız odakta), 44 px'ten alçak tek satır ikonsuz kutular (`page.tsx:1705` 36 px, `karaoke/doluluk/heatmap.tsx:161` 40 px, `onaylar/review-list.tsx` 240, 482, 751, `tutarlilik/consistency-client.tsx:1152`) ve telefonda iki satıra inen eşleşme düğmesi (`satislar/sales-client.tsx:632`). Dökümü devir klasöründe `dp9f/esleme.txt`; doğrulama PR'da |
| 11 | DP-TM | `cn` (`src/lib/utils.ts`) kitin köşe adlarını tanır: `tailwind-merge` `rounded-card` / `rounded-modal`'ı bilmediği için `cn("rounded-xl", "rounded-card")` ikisini de tutuyor, hangisinin geçerli olacağı CSS sırasına kalıyordu; Skeleton'ın varsayılan köşesi (`ui/misc.tsx:10`) kararı | #544 (DP-TM) birleşti (18 Aralık 2026 19:52), yayında (0.105.9, ana dal 59993ebc); yerel CI (Actions kilitli) PR'da. `cn` `extendTailwindMerge` ile kuruldu, `radius` temasına `card` ve `modal` eklendi (tailwind-merge 3.7.0'ın tema anahtarı `radius`); birim testi `tests/cn-kose.test.ts` (yön ve kırılım önekli örnekler dahil). Statik tarama (TypeScript ağacı: 914 `cn` çağrısı, `className` ve `*ClassName` alan 169 bileşen özelliği, 1246 kullanım, bileşenden bileşene geçen sınıf izlenerek; devir klasöründe `dptm/statik-tarama.cjs`): sonucu değişen 6 yer. PageSkeleton'ın dört kart iskeleti (`ui/misc.tsx:18`; 76 dosyada 78 kullanım) ve konsolun özet iskeleti (`yonetim/(konsol)/genel-durum.tsx` 298, 299): `rounded-xl` düştü; önce CSS sırasında `rounded-xl` (12 px) kazanıyordu, şimdi `rounded-card` (18 px), tarayıcıda 1280 ve 390 px'te ölçüldü. Canlı'nın hoparlör satırı (`panel/live/output-picker.tsx:124`, ToggleRow): `rounded-card` düştü; önce de şimdi de `rounded-none` (0 px). Disclosure'ın karo başlığı (`giderler/history-ui.tsx:213`): tekrar eden `rounded-card` bire indi, köşe aynı. `ui/notice.tsx:193`: iki köşe koşulun ayrı dallarında, birlikte gelmez, değişmez. Sunucu çizimi 4 veri durumunda 351 çizim (DP9f'ninkiler ve PageSkeleton, Skeleton, hoparlör satırı): 339 bayt bayt aynı, 4 yalnız ortam yazısında, 8'inde tek bir köşe sınıfı düştü (25 öznitelik: 24 `rounded-xl`, 1 `rounded-card`), class dışında HTML aynı. Skeleton'ın varsayılanı `rounded-xl` kaldı: varsayılanla çağrılan 13 iskeletin 12'si alan, sekme, düğme, satır ya da ikon karosu yerini tutuyor (`rounded-card` onların köşesi de değil; kontroller kitte hap, iskeletleri ayrı dilim), biri kutu (`urunler/[id]/page.tsx:103`), kart yerini tutanlar köşesini kendi veriyor (3 `rounded-card`, 10 `rounded-3xl`, 1 `rounded-2xl`, 1 `rounded-lg`) ve şimdi doğru birleşiyor. Bilerek bırakılan: gölge adları (`shadow-soft`, `shadow-lift`, `shadow-float`, `shadow-glow`) tailwind-merge'de renk sayılıyor (`cn("shadow-lg", "shadow-soft")` ikisini tutar, `cn("shadow-soft", "shadow-black/10")` gölgeyi atar); bugün etkilenen çağrı yok (aynı tarama), ayrı karar. Renkler ve yazı aileleri doğru birleşiyor. `src/components/akmanos/lib/cn.ts` düz `twMerge` (kitin köşe adı orada geçmiyor) |
| 11 | DP9g | Köşelerin kalanı, mağaza (perakende) ekranları: `src/components/magaza` ve `src/app/panel/magaza` (sayım, mal kabul, stok çıkışı, stok özeti, ürün bul, Ürünler, içe aktarma, dosyadan sayım); artı reçete kartı iskeletinin özet kuyusu (`urunler/[id]/page.tsx:97`, DP-TM'den sonra `rounded-card` birleşiyor). Mağaza için ayrı tasarım dili yok, kural aynı | yayında (#545, 0.105.10, 18 Ara 21:12; köşe dalgası bitti, akmanos dokunulmaz). PR #545 taban ana dal 59993ebc; yerel CI (Actions kilitli) PR'da. Kural `docs/TASARIM.md` §1 "Köşe rolü" (belge değişmedi). Tabanda kapsamda 23 dosyada 79 satır ve iskelet satırı. 23 dosyada 73 sınıf değişti: 72 `rounded-card` (66 `rounded-2xl`, 6 `rounded-xl`; kartlar, listeler, seçenek karoları, sayaç ve ilerleme karoları, ikonlu tonlu uyarılar (`sayim-ekrani.tsx:600` tek satırda 36 px: §4 istisnası), gönderim kuyruğu şeridi (44 px ölçüldü), katlanır KRA bölümü ve özeti, onay penceresinin değer kuyusu, iskeletin özet kuyusu (16 px'ten 18 px'e, ölçüldü)), 1 köşe silindi (Ürünler'de satırın bağlantısı `urun-listesi.tsx:113`, çizgiyle ayrılan liste; vurgu artık düz). `rounded-full`'a giren yok (tek satırlık kontrol kapsamda yok). Bilerek bırakılan 7 satır (6 dosya): menü satırları (`magaza/urunler/page.tsx:198` kategori düğümü, `magaza/urunler/[id]/page.tsx:138` çeşit satırı, `sayim-ac-formu.tsx:94` kategori ağacı satırı; 44–72 px, 12 px) ve tek satırken 44 px'ten alçak kalan listeler (`sayim-ekrani.tsx:862` sayılanlar, stok çıkışında tek ürünle 40 px ölçüldü; `fark-listesi.tsx:274` bilinmeyen barkodlar 40 px ölçüldü; `_fis/belge.tsx:242` 36 px, `toplu-islem.tsx:275` 36 px; DP9f'nin iki listesi gibi). Doğrulama (devir klasöründe `dp9g/`): sunucu çizimi taban ve dal, Nairobi (mağaza), Mombasa (açık sayım), Eldoret (açma formu), Tuzla (kafe) ve "Tümü"de; kafede ve "Tümü"de mağaza ekranı kapalı, iki tarafta aynı. Tarayıcıda 46 sahne (1280 ve 390 px; onay, Bitir ve Tamamla pencereleri açıldı, onaylanmadı). Ayrıntı ve sayılar PR'da |
| 11 | Köşelerin kalanı (DP9g'den sonra) | Sayfaların ve bileşenlerin elle yazılmış köşeleri. `rounded-lg/xl/2xl` (yönlü biçimleri dahil) tabanda 244 dosyada 679 satır; DP9a–DP9f'den sonra 133 dosyada 308; DP-TM'den sonra 134 dosyada 309 (`src/lib/utils.ts`'in yorumu); DP9g'den sonra 118 dosyada 236 satır: sayfalar (`src/app`) 71 dosyada 107 (`src/app/panel` 56 dosyada 85: hepsi DP9b–DP9g'nin bilerek bıraktıkları, `magaza`'nın 3'ü dahil; giriş, davet, bağlan ve konsol giriş ekranları ile konsol sekmeleri 14 dosyada 21; `menu/page.tsx` 1), bileşenler (`src/components`) 46 dosyada 128 (`akmanos` 20 dosyada 90; DP9e'nin bilerek bıraktığı 33 satır, 21 dosya; `magaza` 4; `barkod` 1), `src/lib/utils.ts` 1 (yorum). `src/components/akmanos` dokunulmaz: sahibin kuralı, kaynak olduğu gibi duruyor (AkmanOS kitinin kopyası); köşe dalgası oraya girmez. Giriş ekranlarının köşeleri ayrı karar. Kitin kendi dosyalarında kalanlar (DP9e'de bilerek bırakıldı, gerekçesi DP9e satırında): `wizard.tsx:142`; `stat-breakdown.tsx:204`; `icon-tile.tsx:43`; `info-tip.tsx:141`; `misc.tsx:10` (Skeleton; DP-TM'de varsayılan bilerek `rounded-xl` kaldı); `terim.tsx:125`. Sayıma girmeyenler: `rounded-3xl` (ayrı karar, aşağıda "Köşe 3xl"), `rounded-sm` / `rounded-md`, `rounded-[…]`. DP8 ve DP9a'nın kart yaptığı kutulardan yeni kurala (44 px'ten alçak, ikonsuz, tek satır) giren aday: Gelir-gider'in online satış kartında "henüz çekilmedi" bilgi kutusu (`gelir-gider/site-sales-card.tsx:186`, `py-3 text-[13px]`; metin uzun, yalnız tek satıra sığan geniş ekranda 44 px'ten alçak); bakılıp karar verilir. Kural `docs/TASARIM.md` §1 "Köşe rolü"; ayrıntılı eşlemeler devir klasöründe `dp8/`, `dp9/`, `dp9b/`–`dp9g/esleme.txt` | yayında (#551, 0.105.12, 20 Ara): giriş ekranları kendi dilinde kalır, iskeletleri kartın köşesini aldı; akmanos dokunulmaz |
| 11 | Köşe 3xl | `rounded-3xl` (20 px) için tüm depoda ayrı karar: kitin kartı 18, penceresi 22 px. Ödemeler'de E-posta bildirimleri (`notifications-section.tsx:177`, `179`) ve Tüm hatırlatıcılar (`all-reminders.tsx:103`, `105`) bölümleri 20 px, yanlarındaki liste kartı 18 px; ortak alt sayfa (`hatirlaticilar/sheet.tsx:149-150`, `rounded-t-3xl` / `sm:rounded-3xl`) 20 px, kitin Dialog'u 22 px | yayında (#551, 0.105.12, 20 Ara) |
| 11 | Asistan sekmeleri | Panel asistanındaki "Panel asistanı / Sesli asistan" sekmeleri kitin Segmented'inin tersi: kapsayıcı iz değil, seçili sekme gri hap (Segmented'de gri iz üstünde beyaz seçili parça; aynı ekranda "Bugün / Yarın"da gri, seçili olmayan demek). Görünüm kite çekilir, `tablist` rolü korunur (Segmented `radiogroup`) | yayında (#552, 0.105.13, 20 Ara) |
| 11 | DP10 | ŞUBE-SABİTLE'nin siteye toplu yazımı; canlı site fiyatına yazdığı için birleştirmeden önce sahibe sorulur | sırada |
| 12 | DP11 | AS1-1 asistan işlem sözleşmesinin çekirdeği (`docs/planlar/asistan-2.md` §9) | zaten yapılmış: 0.39.0, 4 Aralık |
| 12 | DP12 | AS1-2 vardiya haftası (toplu kart, fark, part-time maliyeti, tek Geri al) | zaten yapılmış: 0.43.0, 4 Aralık |
| 12 | DP13 | AS1-3 netleştirme ve doğrulama bütün sözleşmelerde | yayında (#531 #535 ile girdi, 0.103.0, 18 Ara 09:41), bir kez bağımsız incelendi: 19 bulgunun 18'i doğrulandı ve düzeltildi (biri kısmen: DP13 (7)), biri çürütüldü; düzeltme ayrıca incelendi: 10 bulgunun 9'u doğrulandı ve düzeltildi, biri çürütüldü. Üçüncü incelemede 192 açık isteğin 59'unda soru çıkıyordu: hafta ve ay sorusu tersine çevrildi (yalnız tanınan sade istekte; aynı derlemde 0 soru), Geri al'ın üç açığı kapandı. Bu son değişiklik ayrıca incelenmedi; kural derlemde olmayan 59 cümlede de denendi (45 açık, 14 belirsiz; hepsi doğru). Göç yok: 17 işlemde belirsizlik seçenek düğmeli tek tip soru, yazımdan sonra kodla yeniden okuma; kararlar aşağıda "DP13" |
| 12 | DP-A3 | Bağlantı yanıtı Uzaktan anahtarlarını yeni adla gönderir (kasanın A3'ü); Tuzla ve Marina kasaları bir kez yeniden başlar | sahibe sorulur |
| 13 | DP14, DP15 | L9-d: `src/lib/calc/engine.ts` ve `src/server/db/schema.ts`'i bölmek; en sona, açık PR yokken | yayında (18 Ara 14:40). DP14: #537 (sürüm yok). `engine.ts` yerinde, giriş dosyası oldu; kod `src/lib/calc/engine/` altında sekiz modülde. Saf taşıma: dışa açık 112 ad ve tipleri, 118 üst düzey bildirimin metni taban ile aynı; motoru içe aktaran dosyalara dokunulmadı. `createModel` tek kapanış olduğu için `engine/model.ts` 2805 satır kaldı (1 Ocak'ta on üç bölüme ayrıldı: #712). DP15: #539 (sürüm yok, göç yok). `schema.ts` yerinde, giriş dosyası oldu; tablolar `src/server/db/schema/` altında dokuz modülde. Saf taşıma: dışa açık 126 ad ve tipleri, 137 üst düzey bildirimin metni taban ile aynı; `drizzle-kit generate` değişiklik bulmaz, tablo dökümü aynı sırada. Giriş dosyası tabloları adlarıyla sayar: yeni tablo modülüne yazılır ve o listeye eklenir |
| ek | HS1a | Kayıtlı şubeyi silme: önce kapatılır, kayıtları dosyaya indirilir, adı yazılınca Silinenler'e taşınır (hiçbir seçicide, listede ve kasada görünmez; para tutarları "Tümü"den düşer; istenince geri alınır). Faturası ya da kapanmış ayda kaydı olan şube taşınmaz | yayında (#522 #528 ile girdi, 0.99.0, göç 0139) |
| ek | HS1b | Silinenler'den kalıcı silme: önizleme, engeller (fatura, kasadan ödenen cari, şubeler arası transfer, başka şubenin ayar ya da şablon bağı, müdür hesabı, sürekli stok defteri), tek işlemde; kapsam testle kilitli | yayında (#523 #528 ile girdi, 0.100.0) |
| ek | HS2 | Asıl yöneticinin parola kurtarma kodları, konsolda parola değiştirme, e-posta gönderiminin durumu ve açma adımları, e-posta kilidinin nedeni; sıfırlamanın uçtan uca testi | yayında (#524 #528 ile girdi, 0.101.0, göç 0140) |
| ek | Kör sayım testi | `tests/magaza-sayim-onay-db.test.ts` ara sıra düşüyordu: rastgele olay kimliğinde kasanın sayısına denk gelen rakam sızıntı sanılıyordu; kimlikler artık sıradan üretilir | yayında (#529 #535 ile girdi; yalnız test) |
| ek | Fiş ayı | Asistanın kasadan çıkan kartı geçen ayın fişinde giderin ayını kasanın gününden yazıyordu (DP13 kararlarının "Ayrı küçük iş"i) | yayında (#538, 0.105.4, göçsüz, 18 Ara 13:54), bir kez bağımsız incelendi: önemli bulgu yok, 4 küçük bulgunun 3'ü düzeltildi (sürüm notunun alıntısı, giderin günü tek yerde hesaplanır, aynı ayda başka gün ve kasanın gününden sonraki fiş testte); geçmiş ay cümlesi harcama kartınınkinden bilerek ayrı (kasa satırı bu ayda kalır, ay adı ayırır): kart giderin gününü yazımın kuralıyla (`expenseDateFor`) hesaplar; "Giderin günü" satırı, para etkisi giderin ayıyla, uyarı iki günü ayrı söyler, gider geçmiş aya düşüyorsa uyarı. Yazım değişmedi |
| ek | Tahsilat iptali | Kasada aynı gün iptal edilen açık hesap tahsilatı gün kartında ve gün sonu e-postasında ödeme iptallerinden ayrı satırda; sözleşmeye `refunds[].kind` (`tahsilat` / `odeme`, yoksa ödeme iptali) | yayında (#547, 0.105.11, 19 Ara 13:19); kasa alanı KS38'den beri gönderir |

**Birleşti (17 Aralık 2026 20:08, PN07–PN16):** #511–#521 tek birleştirmeyle (uç #521) ana dala girdi ve yayında: ana dal
0.94.7'den **0.98.0**'a, son göç **0138** (PN07). Birleşen ağaç zincirin denenmiş ucuyla aynı. Ayrıntılı devir: depo dışındaki
`~/Downloads/asilpos-worktrees/devir-16-aralik/devir-panel-kenya-3.md`.

**Birleşti (17 Aralık 2026 21:37, HS ve DP1–DP4):** #522–#528 tek birleştirmeyle (uç #528) ana dala girdi ve yayında: ana dal
25deb567, **0.101.3**, son göç **0140**.

**Birleşti (18 Aralık 2026 09:41, DP5–DP9a ve DP13):** #529–#535 tek birleştirmeyle (uç #535) ana dala girdi ve yayında: ana dal
43d4582f, **0.105.2**, son göç **0143** (144 göç; canlıda üçü 2 saniyede uygulandı). Birleşen ağaç zincirin denenmiş ucuyla
aynı.

**Birleşti (18 Aralık 2026 13:54, DP9b ve asistan fiş ayı):** #536 (DP9b) ve #538 (asistan fiş ayı) birleşti (18 Aralık 2026 13:54), yayında:
ana dal 277c1a4d, **0.105.4**, göç yok. #537 ve #539 (motor ve şema bölmesi) birleşti, yayında (18 Aralık 2026 14:40; sürüm ve göç yok):
ana dal 015418e8.

**Birleşti (18 Aralık 2026 15:15, DP9c):** #540 (DP9c) birleşti (18 Aralık 2026 15:15), yayında: ana dal cb5ea5af, **0.105.5**, göç yok.

**Birleşti (18 Aralık 2026 16:18, DP9d):** #541 (DP9d) birleşti (18 Aralık 2026 16:18), yayında: ana dal 5f3f1c35, **0.105.6**, göç yok.

**Birleşti (18 Aralık 2026 17:44, DP9e):** #542 (DP9e) birleşti (18 Aralık 2026 17:44), yayında: ana dal 20f0b6de, **0.105.7**, göç yok.

**Birleşti (18 Aralık 2026 18:48, DP9f):** #543 (DP9f) birleşti (18 Aralık 2026 18:48), yayında: ana dal 7536a052, **0.105.8**, göç yok.

**Birleşti (18 Aralık 2026 19:52, DP-TM):** #544 (DP-TM) birleşti (18 Aralık 2026 19:52), yayında: ana dal 59993ebc, **0.105.9**, göç yok.

**Birleşti (18 Aralık 2026 21:12, DP9g):** #545 (DP9g) birleşti (18 Aralık 2026 21:12), yayında: ana dal 8616b150, **0.105.10**,
göç yok. Köşe dalgası bitti (akmanos dokunulmaz).

**Birleşti (18 Aralık 2026 akşamı, #546):** güvenlik açıklı alt bağımlılıklar (229a5fe1; yalnız `package-lock.json`, sürüm artmadı, sürüm
notu yok). Dependabot'un 5 açık uyarısından 3'ü kilit dosyasında kapandı: `cross-spawn` 7.1.0 → 7.1.1 (yüksek), `semver`
7.8.5 → 7.8.6 (orta; `sharp` ve `is-bun-module` altındaki iki kopya; aynı danışmanın 6.x aralığındaki geliştirme kopyası da
6.3.1 → 6.3.2), `minimatch` 11.0.9 → 11.0.10 (düşük, geliştirme).
`exceljs` 4.4.0'ın altındaki 2 uyarı #592 ile kapandı (22 Aralık): `package.json` `overrides` `unzipper`'ı 0.12.5'e, `glob`'u
14.0.6'ya çeker. Panel `unzipper`'ı çağırmaz: `exceljs` onu yalnız akışlı okuyucuda (`WorkbookReader`) yükler, panel `xlsx.load`
(JSZip) ve yazma kullanır.

**Birleşti (19 Aralık 2026 13:19, tahsilat iptali):** #547 birleşti, yayında: ana dal 91737a6f, **0.105.11**, göç yok.
Kasanın gün gövdesinde `refunds[]` satırına isteğe bağlı `kind` geldi: `"tahsilat"` aynı gün iptal edilen açık hesap (cari)
tahsilatı, `"odeme"` satış ödemesinin iptali; alan yoksa (bugünkü kasa) ödeme iptali sayılır. `"cari"` bilerek seçilmedi:
`payments[].kind: "cari"` bir ödeme türüdür. Ingest bilinmeyen alanı reddetmiyor, zod sessizce düşürüyordu; artık alan
saklanır, tanınmayan değer yalnız alanı düşürür (günlüğe `refunds.N.kind`). `refunds` yine yalnız gösterimdir, hiçbir
toplama girmez. Alanı göndermeyen kasanın günü gün kartında ve e-postada baytı baytına aynıdır. Kasa alanı KS38'den beri
tahsilat iptalinin satırına yazar (docs/ASILPOS.md).

**Kasa (19 Aralık 2026 13:36):** sahibin "her şeyi maine gönder" sözüyle kasa zinciri #380–#413 tek squash'la kasa ana
dalına girdi (56972234, **0.78.1**; ara PR'lar notla kapatıldı, dallar duruyor). `lafpos.laffogato.net/guncelleme/surum.json`
0.78.1'i veriyor; kasalar gün sonunda kurar. Kasa kalanları kasa deposunun `docs/KALANLAR.md`'sinde; sıradaki KS37
(İngilizce üçüncü tur ve dar ekranda arama özeti) ve KS38 (tahsilat iptalinin türü).

**GitHub Actions'ın kilidi (17 Aralık 2026'da başlamıştı, faturalama) kalktı:** CI yeniden koşuyor. Kilit sürerken birleşenlerin
adımları yerelde koşuldu (günlükler depo dışında, `devir-16-aralik/`).

**Devir (17 Aralık 2026 gecesi, hesap ve şube: #522 HS1a, #523 HS1b, #524 HS2; yayında):** iki göç var (0139, 0140; ikisi de
yalnız boş sütun ve denetim ekler). Şube silmenin kilit sırası para kaydınınkiyle aynıdır (PN14: önce şube satırı,
sonra dönem). Yeni şube tablosu, şube sütunu ya da şube adlı durum kaydı ekleyen her iş kalıcı silmenin kurallarına ve dışa
aktarmaya bir satır ekler: ekleyene dek `tests/sube-kalici-silme-db.test.ts` ve `tests/sube-silinenler-db.test.ts` düşer.
İki küçük artık (sahipsiz `photos` satırları; Silinenler'deki şubenin onaylanabilen istekleri) #556'da kapandı (0.105.17).

**Devir (17 Aralık 2026 gecesi, DP1–DP4: #525–#528; yayında):** göç yok. Zincir birleştirmede PR'ların tabanı
birleştirmeden önce `main`'e çevrilirse hepsi kendiliğinden "birleşti" olur, elle kapatmak gerekmez. DP2 vergi takvimini
bilerek değiştirir: KDV-2 satırı yalnız tevkifatlı alışı ya da yurt dışı hizmeti olan ayda çıkar; düzenli tevkifatlı
tedarikçide içinde bulunulan ayın satırı fatura kaydedilince görünür, önden görünmez.

**DP5 kararları (17 Aralık 2026; fatura kategorileri, göç 0141; docs/PARASUT.md › 4a):**
- Kayıtlardaki kategori değeri değiştirilmedi: fatura, Aylık harcamalar bağı ve Paraşüt kuralı kategorinin **anahtarını**
  (ilk adını) taşır, ad ayrı alandadır. Ad değişince hiçbir kayda dokunulmaz, rapordaki satır yerinde kalır; kapalı aylar da
  oynamaz.
- Ortağın adını taşıyan kategori değeri kayıtlarda olduğu gibi durur. Kod, belge ve testler onu adıyla değil rolüyle
  ("ortak hesabı") bilir. Adın depoda kaldığı yerler: göç 0141'in bir kerelik tohumu (çıktılar göçten öncekiyle aynı kalsın
  diye) ve göçten önceki çıktının altın dosyaları (yeniden üretilmez). Sahip ekrandaki adı Ayarlar › Fatura kategorileri'nden
  değiştirebilir; anahtar değişmez.
- Rol eklerken seçilir, sonra değişmez: değişseydi geçmiş ve kapalı ayların gelir-gideri oynardı. Yanlış rolle eklenen
  kategori kullanılmadıysa silinip yeniden eklenir.
- Kodun anahtarla bildiği on iki kategori silinmez; Hammadde & İçecek, Komisyon ve Diğer pasife de alınmaz (form ve eşitleme
  bunlara yazar). Kullanılan kategori silinmez, pasif yapılır.
- Pasif kategoriyi eşitlemenin ipuçları seçmez; açık kural ve tedarikçinin geçmişi seçmeye devam eder. Tersi olsaydı pasife
  alınan kafe dışı kategorinin tedarikçisinden gelen yeni fatura kafenin giderine düşerdi.
- Kayıtlardan tabloya yabancı anahtar konmadı: eski kod göç uygulanmış şemada çalışır, listede olmayan eski değer gider sayılır.
  Yerine işlem kilidi var: kategori yazan her işlem (fatura, toplu değiştirme, geri alma, kural, harcama bağı, eşitleme)
  paylaşımlı, silme ve kaydetme özel kilidi alır, denetim yazımla aynı işlemdedir. Sıra: kapalı ay kilidi, kategori kilidi,
  satır kilitleri; listeyi değiştiren işlem başka kilit almaz ve 5 sn'den çok beklemez ("Şu an panelde kayıt yazılıyor").
  Eşitleme sürerken silinen kategoriyle gelen fatura "Diğer" ile açılır, kontrol bekler; çalışma durmaz.
- Form bütün listeyi yazdığı için dayandığı listeyi (sıra, ad, aktiflik) de gönderir; bu arada başkası bir şey değiştirdiyse
  kayıt reddedilir, sayfa kendiliğinden yenilenir. Açık formda dokunulmamış ad, aktiflik ve sıra sunucudaki yeni değeri alır,
  yazılmakta olan korunur. Kayıt kaydedilen listeyi döner ve form sayfayı beklemeden ona dayanır (Ayarlar'ın en yavaş kartı
  saniyeler sürebilir; kendi ikinci kaydı bayat sayılmasın). Kayıt sürerken yapılan değişiklik gönderilen hâle göre ölçülür:
  ilk hâline döndürülen ad, aktiflik ya da sıra silinmez, "kaydedilmedi" olarak durur.
- Ad kaydedilirken iç boşluklar teke iner, görünmeyen karakterler ayıklanır; form karşılaştırmayı temizlenmiş adla yapar
  (sondaki boşluk "kaydedilmedi" uyarısı bırakmaz). Seçeneğin değeri (anahtar) her seçim kutusunda açık yazılır.
- Silinen Paraşüt faturalarının geri alınabilir kopyaları kategorinin silinmesini durdurmaz; aynı ad (başka yazımla da)
  yeniden eklenince eski anahtar üstlenilir ve "Geri al" çalışır. Değer yalnız kopyadaysa yeni kategorinin yeri serbesttir;
  faturada, kuralda ya da harcama bağında duruyorsa Gider kalır (o kayıtlar bugüne kadar gider sayıldı).
- "Mal maliyeti = …" yazısı tutara giren bütün mal kategorilerini yazar (faturası olan pasifler de, çalışma kitabıyla aynı);
  "Kategorisini … yapın" yalnız seçilebilenleri. "Aynı gider iki kez" uyarısı kategorinin görünen adına bakar.
- Göç 0141'in geri dönüşünde tablo düşürülmez (eski kod tabloyla da çalışır); düşürülecekse göç kaydı da aynı işlemde silinir,
  yoksa yeniden yayında tablo geri gelmez (docs/DEPLOY.md § 7, bütün göçler için).
- Yeni tablonun şube sütunu yok (liste işletme geneli): kalıcı silme ve dışa aktarma kurallarına satır gerekmedi.
- Göçten önceki ekrandan bilerek ayrılan iki yer: Ayarlar (yeni bölüm; "Kategoriler" bölümünün adı "Ürün kategorileri" oldu) ve
  Faturalar'da kategorisi listede olmayan eski kayıt: seçim kutusu önceden ilk kategoriyi gösteriyordu, artık kaydın kendi
  değerini gösterir. Seçeneklerin HTML'inde değer artık açık yazılır, görünüm aynıdır. Öbür sayfalar, çalışma kitabı, muhasebe
  paketi, asistan ve özetler aynı.

**DP6 kararları (17 Aralık 2026; hammadde kategorileri ve sayım grupları, göç 0142; docs/AYARLAR.md § 10):**
- DP5'in kuralları aynen: kayıtta değişmeyen anahtar, ekranda ad; bayat form reddi; kaydın dönen listesi; ad temizliği; silme
  ile yazım aynı kilitte sıraya girer, listeyi değiştiren en çok 5 sn bekler. Düzenleyici ve sunucu parçaları iki dilimde
  ortak (`src/lib/named-list.ts`, `src/server/named-list.ts`, `ayarlar/list-editor.tsx`, `list-rows.ts`); fatura
  kategorilerinin davranışı değişmedi.
- Sayım ekranının ve çalışma kitabının grup sırası bu listeden gelmez, bugünkü gibi malzemelerin sırasıdır: önce böyleydi,
  listeye bağlansaydı düzenlenmemiş listede de sıra değişirdi. Kart bunu söyler. Sahip isterse ayrı iş.
- Kategori ile sayım grubu arasında kayıtlı bağ kurulmadı (eskiden de yoktu): malzeme ikisini ayrı taşır, kart her satırda
  öbür listedeki yerini yazar, öneri malzemelerden çıkar.
- Silinmeyenler: Ambalaj, Sos & Şurup, Püre, Diğer; AMBALAJ MALZEMELERİ, DİĞER GIDA ÜRÜNLERİ (kod anahtarlarıyla özel
  davranır ya da onlara yazar). Diğer ve DİĞER GIDA ÜRÜNLERİ pasife de alınmaz. Pasife alınan ya da adı
  değişen Ambalaj, Sos & Şurup ve Püre'nin hesabı aynı kalır.
- Stok defterinin dondurulmuş açılış ve mühür satırlarında grubun anahtarı durur, yeniden yazılmaz; orada duran grup silinmez
  (geçmiş dönem adsız kalmasın).
- Hammadde formunda yazılan yeni kategori önceki gibi çalışır ve artık listeye girer; kayıt o zaman özel kilitle başlar.
  Personelin "Listeye ekle"si yeni grup açmaz, yalnız listedekini seçer; yöneticinin eklediği malzemesiz grup orada sonda çıkar.
- "DİĞER" sayım grubu adı olarak alınamaz: grubu boş kalemlerin başlığıdır, iki ayrı başlık aynı görünürdü.
- Anahtarla çalışan bağlantılar ve süzgeç adresleri (Hammaddeler'in kategori süzgeci, Stok sayımı'nın `?grup=` adresi)
  anahtarı taşır; eski bağlantılar açılır.
- Deftere sayım grubu yazan dört işlem (açılış dondurma, açılışa ekleme, mühür ve yeniden mühür) defter kilidinden önce liste
  kilidini alır (sıra: liste, defter), ama **beklemeden**: defter işlemlerinin kilit bekleme payı doludur, dördüncü bekleme işlemin
  süresini taşırırdı. Liste tam o an kaydediliyorsa işlem "biraz sonra yeniden deneyin" der, zamanlanmış koşu sonra dener.
  Grubu hesaptan sonra silinen dönem yazılmaz; listede hiç olmamış eski değer, malzemesi ya da defterde kaydı durdukça yazılır.
- Kayıtlarda aynı adın birkaç yazımı duruyorsa eklenen satır birini üstlenir: önce birebir yazılan, sonra yalnız boşluğu farklı
  olan, sonra sıralamada ilk gelen. Öbür yazımlar eski değer olarak kalır; kart onların malzeme kartından düzeltileceğini
  yazar. Fatura kategorilerinde de aynı (ortak yardımcı).
- Mağaza sayımı ve kör sayım ürün kataloğunun kategorisini kullanır, bu listelere bakmaz; kasaya giden tek yer mal girişi
  listesinin kategori başlığıdır, yeni adla gider (sözleşme aynı).
- Göç geri alınırken tablolar düşürülmez (docs/DEPLOY.md § 7). Şube sütunu yok: kalıcı silme ve dışa aktarma kurallarına satır
  gerekmedi.

**DP7 kararları (18 Aralık 2026; sabit giderin grubu ve kira stopajı kalemi işareti, göç 0143; docs/PROMPT-VE-PLAN.md madde 3):**
- Planın "stopaj tahmini": kalemin stopaj profili ("Ödemeden kesilen stopaj", `tax_withholding`) 27 Kasım'dan beri pencerede
  seçiliyor. Addan kalan tek stopaj tahmini "Kira stopajı iki kez sayılabilir" uyarısının (Gelir-gider'in stopaj satırı ve
  Genel bakış) "Kira stopajı" adlı kalemi tanımasıydı; ikinci alan o (`rent_stopaj_item`, "Kira stopajı kalemi").
- Göç doldurmaz, iki boş sütun ekler. Boş kalem DP7'den önceki kuralla adından bulunur (aynı fonksiyon,
  `src/lib/fixed-expense-choices.ts`). SQL'de yeniden yazılan kural her adda aynı sonucu veremezdi: küçük harf, Türkçe İ/ı ve
  aksan katlaması veritabanının yerel ayarına bağlı. Test, kuralı eski koddan kopyalanan başvuruyla 50 ad × 4 bölümde karşılaştırır.
- Pencere grubu her kayıtta yazar (seçilen ya da önerilen; planın "göçle doldurulur"u yerine zamanla her kalemde kayıtlı
  seçim): pencereden kaydedilen kalemin grubu saklanır, adı değişse de değişmez; hiç kaydedilmeyen kalem adından bulunur.
  Saklı grup yokken öneri "Kaydedince bu grup saklanır" notuyla görünür. "Kira stopajı kalemi" yalnız sorulduğunda yazılır:
  Türkiye şubesinde, resmi kirası olmayan kira kaleminde ya da kalem kira stopajı sayılıyorsa (açılıştaki değeri, gösterilen
  değeri ya da dokunulmuş seçimi; `fixedChoiceForm`). Soru anahtarın o anki değerine bağlı değil: kapatılan anahtar yerinde
  kalır, "değil" yazılır (bağımsız inceleme). Yabancı şubede işaret reddedilir; grup serbest, alanın açıklaması orada
  Harcamalar'daki etkisini söyler (aday sırası, aylık girişe çevirirken açılan kategorinin grubu).
- Genel bakış balonunda Kira ve Personel açıklamaları ("Ortak gider / aidat", "Muhasebeci") "grubu seçilmedikçe Diğer'de
  sayılır" der, her grubun balonu seçimin sabit gider penceresinde yapıldığını söyler (`panelHint`, `PANEL_GROUP_CHOICE_NOTE`,
  `panelFlowInfo`; yalnız panel). **Sahibin kararına bırakıldı:** çalışma kitabının "Para nereye gitti?" satır notu ve dışa
  aktarım grubun eski açıklamasını ("Muhasebeci Diğer'de sayılır", "Ortak gider / aidat Diğer'de sayılır") taşımaya devam
  eder; değiştirmek para altın dosyalarını (`tests/fixtures/para-altin/calisma-kitabi.json`, `db/disa-aktarim.json`)
  değiştirir, altınlar yeniden üretilmez ve elle de değiştirilmez.
- Eylemde alan verilmezse değişmez (devam kopyası, eski sekme), `null` seçimi kaldırır (addan döner). İşlem geçmişi yalnız
  sonucu değişen seçimi yazar (" · Genel bakış grubu: Reklam", " · kira stopajı kalemi değil").
- Ödemeler'deki hatırlatıcının "kira stopajı / muhtasar" türü hatırlatıcının kendi penceresinde seçilir (0.108.0); seçilmeyen
  başlıktan tanınır (`src/lib/reminders.ts`). Gelir-gider ve kâr gruba bakmaz; değişen yalnız "Para nereye gitti?",
  Aylık harcamalar'a dönüştürmenin kategori grubu ve Harcamalar'ın aday sırası (hepsi aynı fonksiyondan).
- Göç geri alınırken sütunlar düşürülmez: eski kod onları okumaz. Şube sütunu eklenmedi: kalıcı silme ve dışa aktarma
  kurallarına satır gerekmedi (satırla birlikte gider).

**Koşula bağlı (koşul gelince dilim olur):** yabancı kafede Ürünler ve Fiyatlar şubenin parasıyla, zayi ve ikram maliyeti,
ikram içgörüsü (K-23; yabancı para birimli bir kafe açılınca, Kenya kafesinin menüsü bugün boş); yabancı şubede ay sonu tahmini, başabaş,
kâr hedefi ve İşçilik / ciro (K-12b; ülkeye
göre bordro, S-09); gerçek katalogla kasaya giden liste boyutunun yeniden ölçülmesi (✓ 20 Aralık'ta tedarikçinin gerçek dökümüyle ölçüldü:
1.403 kalem, tek sayfa, 549,9 KB, sıkıştırılmış 46,3 KB; `docs/PERAKENDE-KATALOG.md` §10.11).

**Sahipte:** §5 (gider denetiminin soruları, sahibe sorular, anahtar ve hesap, kararlar, veri, avukat) ve §6 Takvim.
Ayrıca canlı veride geri alınamayan işler: Marina'nın kasa komutları ve ikiz satırları (§4 "Önce bu"), kasa deposundaki
dokuz eski dal, ModPOS tablolarının silinmesi (MK3), sitedeki `PARASUT_*` değerlerinin silinmesi (§6), DP-A3, DP10; Kenya
açılış koşulları (kasanın elle gönderime alınması, açılış sayımı, ürün dosyası, Kenya personeline panel hesabı) ve canlıda
"Mobil para (M-Pesa)" özelliğinin açılması; kasa farkı toleransı (aşağıda "Kapsam kararları"). Dış bilgi bekleyenler:
müşavirin fiş metinleri, M-Pesa otomatik onayı (Daraja hesabı), kart cihazı, gerçek okuyucu ve yazıcı denemeleri, fotoğraf
okuma için gerçek Z ve fiş fotoğrafları (P8), 2027 bordro değerleri (L10).

**Sahibin 16 Aralık yetkisiyle önerilen seçildi** (sahip 16 Aralık'ta "önerdiğin gibi ilerle, benim kararlarımda da" dedi;
her biri sonradan değiştirilebilir):

| No | Soru | Seçilen | Gerekçe |
| --- | --- | --- | --- |
| S-01, S-02, S-05 | eTIMS ve KRA PIN; muhasebe yazılımı | İlk aşamada muhasebeciye aylık Excel (PN11); eTIMS ve PIN sonra | eTIMS hesap, sertifika ve cihaz ister; Excel bugün yapılabilir. Fiş "vergi faturası değildir" uyarısını korur |
| S-03 | Kasiyer stok adedini görür mü | Evet, mağaza satış ekranının "Ürün bul"unda; Ayarlar'da kapatılabilir (kasa işi) | Müşteri "var mı?" diye sorar; kör sayımda kapsam dışı ürünün adedi gizli kalır |
| S-04 | Değişim ve mağaza kredisi | Açılışta yok, yalnız iade (`magazakredisi` "sırada" kalır) | Kredi muhasebe ve sahtecilik yükü getirir |
| S-07 | Kenya'da fatura bağlantısı ve Paraşüt | Yok (Paraşüt Türkiye'ye özgü); PN04'ün bilgi kartı "bağlı değil, isteğe bağlı" | — |
| S-08 | Kenya'yı kim yönetecek | "Panel şimdilik Türkçe" kararının yerini kişiye bağlı dil aldı (21 Aralık, §7; docs/DIL.md); kasanın mağaza ekranları şubenin dilinde; Şube sahibi rolü (KP-34) sonra | Kasa personeli İngilizce, panel sahibin |
| S-09 | Ülkeye göre bordro | Şimdi değil; maaş gider olarak girilir | Hukuki ayrıntı ve yıllık değişim; muhasebeci hesaplar |
| S-10 | Şube karşılaştırmada kur dönüşümü | Yok (Şube karşılaştırma yabancı şubede "para"da kalır) | Programın kuralı: para dönüşümü yok |
| S-12 | Kenya'da "Giderler & maaşlar" başlığı | Aynı kalır | — |
| S-13 | Kenya ürünleri QR menüde ve uygulamada | Hayır | Mağaza, kafe değil |
| S-14 | Numune ayrı çıkış nedeni mi | Evet (kasanın mal çıkışında) | Az iş, raporda ayrı görünür |
| — | Kesirli satış (metre, kilo) | Şimdi değil | Mağaza adetle satıyor |
| — | Açık hesap tahsilatının iptali | Önce yalnız mağazada (kasa); Tuzla ve Marina'ya sonra | Canlı kafeyi değiştirmemek |

**Kapsam kararları (16 Aralık 2026, panel dilimleri yazılırken):**
- **PN02:** K-01 ve K-02 P10c'de kapandı: `setBranchPrice`, `applyBranchPrices`, `pinBranch` ve `setPanelBranchPrice` ekran
  kapısından sonra `yabanciMenuSubesiHatasi`'ndan geçer; `setSaleItemBranches` ana para birimi olmayan şubeyi menüye
  almaz, Yeni ürün listesi onu önermez. `cancelBranchPriceRow` ve `undoBranchPin` tutar yazmadığı için kapıya gerek yok
  (P10c "Gereksiz çıkanlar"). PN02'den kalan K-04 (kurulu kasa kilidi iş türü değişikliğini de reddeder)
  0.94.3'te bitti.
- **PN03 (K-03) düştü:** P10c para kaydı kilidine tutarlı hatırlatıcıyı ve ömrü dolmamış içe aktarma taslağını kattı; para
  değerli şube ayarı (şubeye bağlı tutarlı ayar yok) ve kasa işaretleri (ürünün Türk lirası fiyatı) gereksiz çıktı
  (`src/server/actions/branches.ts` `paraKaydiVar`'ın yorumu bunu söylüyor).
- **PN-K:** P12 otomatik kasa notunu, açılış notunu, düzeltme metnini, mobil paranın otomatik rapordan dolmasını ve
  Satışlar'da AsilPOS ay satırlarının salt okunurluğunu kapattı. Kalanları PN-K kapattı (0.94.7): fotoğraf okuma isteminin para birimi,
  sesli okunuşta para adları, iki fark sözcüğü yardımcısı, elle "AsilPOS'tan doldur"un mobil parası. Haftalık özetin kasa
  geçmişi PN09'da (K-10b, 0.95.2). Kasa farkı toleransı (1 ana birim) iki depoda SHA'yla sabit hesap
  sözleşmesinde "1 TL" diye yazılı: iki depo aynı gün birlikte değiştirilmeden yapılmaz, sahipte kalır.
- **Ürün kararları (17 Aralık 2026, sahibin 16 Aralık yetkisiyle; bağımsız incelemelerden sonra):**
  - **DP13 (AS1-3):** (1) Hafta sınırı ve aylık tekrar sorusu asistanın çözdüğü tarihe değil kullanıcının sözüne bakar (model
    "cuma"yı tarihe çevirip gönderiyor, belirsizlik orada görünmez). Kural olumlu listedir (docs/ASISTAN-ISLEMLER.md § 1.15):
    istek sadeyse, öncesinde zaman konuşulmadıysa ve gün iki haftaya uyuyorsa sorulur, gerisinde kart. "Şu söz varsa sorma"
    listesi üç denemede tamamlanamadı. **Bilerek sorulmayanlar (kart açılır):** listede olmayan her söz ("geçen haftaki
    saatlerle", kişi adıyla maaş); gün, hafta ya da dönem daha önce herhangi bir konuda geçtiyse ("Bu hafta ciro ne kadar?",
    asistanın "Cuma günü saat kaçtan kaça?" sorusu); soru ya da karttan sonra gelen ikinci kişi, başka gün ve başka ödeme;
    iki haftaya yayılan günler ("cumartesi, pazar, pazartesi"). Aylık soruda başlık ad sayılmaz (asistan yazıyor: "Gecikmiş
    kira" sade görünürdü). Listeye söz eklemeden önce derleme (`tests/helpers/netlestirme-derlemi.ts`) o sözün açık cümlesi yazılır.
    (2) "Şu aydan itibaren mi, yalnız bu ay mı": bugün ay bazlı ayar değiştiren işlem yok; soru her ay ödenen işin (kira, maaş, SGK, aidat, abonelik) hatırlatıcısına uygulandı,
    AS1-5 ve AS1-6 aynı işlevi kullanır. (3) Doğrulama plan "yapıldı" yazıldıktan sonra çalışır ve 8 saniyede kesilir: okunamayan
    yazım "düştü" sayılmaz. (4) Tutmayan kartta Geri al, kartın "okunan" dediği değerden döner (yoksa "bu arada değişmiş"
    deyip reddederdi; tarayıcı denemesinde bulundu); kart çıktıktan sonra değişen değere dokunmaz. (5) Farkın ayrıntısı yalnız
    kartta, asistana "uyuşmuyor" gider (kişi başına veri kuralı). (6) `resolve` ayrı işlev yapılmadı: 17 önizleme bölünürdü,
    davranış aynı kalırdı. (7) Kısa gün adlarından "Sal", "Per" ve "Paz" tanınmaz (başka sözle karışır): kart. (8) Plan "yapıldı" yazılırken doğrulama "okunamadı, sürüyor" ile başlar; 12 saniye içinde okunan kart
    "kontrol ediliyor" der ve sonucu kendisi okur, sonra "doğrulanamadı" kalır. (9) Aylık soru türü "diğer" olan hatırlatıcıda
    sorulmaz (sözleşme imzası, görüşme); ödeme konuşmada hiç geçmiyorsa da sorulmaz. (10) Seçenek metnindeki köşeli ayraç
    atılmadı (bulgu çürütüldü: kart başlığında eskiden beri aynı; istenirse ikisi birlikte ayrı bir sertleştirme işi).
    (11) Reddedilen Geri al'dan sonra kart "Geri alınamadı: …" der ve okunan değeri yazar; süren geri alma "Geri alınıyor" görünür,
    kart en çok 20 kez yeniden okur (düşen okuma da sayılır). Geri al doğrulama sürerken kapalıdır; kartın göstermediği fark
    varken sunucu geri almaz, farkı döndürür. **Ayrı küçük iş (DP13'ten önce de böyleydi; 0.105.4'te düzeldi, §0 "Fiş ayı"):**
    geçen ayın fişiyle kasadan çıkan giderlere de yazılırken kart "bu ayın gideri" diyordu (2 Ocak'ta "Ocak 2027 gideri"), gider
    ise fişin günüyle geçen aya yazılıyordu; artık kartın ayı ve uyarısı giderin gününü söyler.
  - **PN04:** vergi kodlu KDV satırının etiketi "KDV C %0" (kod orandan önce): önceki gün iadeleri bölümü kasanın metniyle
    bayt bayt aynı olmak zorunda ve muhasebe paketi de bu sırayı kullanıyor; aynı e-postada tek biçim.
  - **PN05:** iade kuralı ülkeden bağımsız: ileride açılacak bir Türkiye mağazasının iadeli ayında da KDV hariç ciro, kâr ve
    Vergi'nin satış KDV'si düşer (kafede iade bloğu yok, çıktı aynı). Ciro elle yazıldıysa düşülmez; "Tümü"de yalnız cirosu
    kasadan gelen şubelerin iadesi. Ay sonu tahmininin oranı iadeli ayda düşer (belgede).
    Kasa raporundaki "Önceki gün iadeleri" kartı da bu koşulu söyler (0.94.8; 0.94.7 sonrası bağımsız incelemenin tek
    bulgusu: kart koşulsuz "Gelir-gider'de bu ayın cirosundan düşülür" diyordu).
  - **PN06:** kart komisyonu yabancı şubenin kârına girmez (Satışlar'da gösterilir, Gelir-gider notu söyler); önceki gün
    iadeleri kart tutarından düşülmez (Türkiye'de de; bankanın iadede komisyonu geri verip vermediği sözleşmeye bağlı).
  - **PN-K:** fiş fotoğrafı okumasında şubenin para birimi için bir şube okuması eklendi: Türkiye'de fiş başına bir sorgu
    fazla (para birimi yalnız şube tablosunda, istem yapay zekâ çağrısından önce kurulur; sıfırlamak için `CurrentUser`'a para
    birimi eklemek sayfa yüklerini değiştirirdi). Artış testle sabit. Personel elle "AsilPOS'tan doldur"da tek mobil para
    toplamını görür (ASILPOS.md'de ikinci bilinçli istisna). Büyük fiş eşiği şubenin parasına göredir (0.203.0). Kalan: fiş isteminin sayı
    biçimi kuralı ve %20
    KDV denetimi Türkiye'nin (Kenya fişi görülünce).
  - **PN07:** kasanın gönderdiği perakende kimliği kabul de edilse reddedilse de satırla saklanır (`perakende_kimligi`) ve
    ürün bağlayan ya da çözen her yol buna bakar: gün alımı, sonradan bağlama, Satışlar eşleştirmesi, Kasada var, Ayarlar
    kartı, stok defterinin okuması; iki veritabanı kısıtı kimlikli satırın Türkiye ürününe bağlanmasını reddeder. Bağımsız
    inceleme, reddedilen (başka şubenin ya da olmayan ürünün) kimlikli satırın boş bağla kimliksiz satırdan ayırt
    edilemediğini ve Türk lirası şubesinde sonradan Türkiye ürününe bağlanabileceğini buldu; seçenek "kararı belgeye yazıp
    bırakmak" yerine kimliği saklamak seçildi (kabul ölçütü "hiçbir yoldan"). Satışlar kimlikli satırı
    eşleşmeyenlerden ayrı, "Mağaza ürünü" olarak gösterir (0.107.0).
  - **PN08:** yabancı şubede asistan kârı yalnız ülkenin KDV oranı biliniyorsa verir (ekranlar da öyle; oran yoksa "KDV
    oranı bilinmiyor"); kaçak listesi tutarsız okunduğu için kalemleri sayım birimindeki miktara göre seçer ve sıralar
    (lira fiyatı yok); kapalı ekrana (Kaçak raporu, Ödemeler) bağlantı verilmez, kaçak Kayıp önleme'ye bağlanır. Asistan
    yabancı kasada eşleşmeyen adları listelemez, Ayarlar kartının cümlesini söyler. Sesli asistanın dört aracı P12'nin
    altınına eklenmedi (Türkiye altını yeniden üretilirdi); gün sızıntı taramasında ayrı testle taranır.
  - **PN09:** yabancı şubenin sabah ve haftalık özeti Türkiye özetine eklenmez, şubenin parasıyla ayrı e-posta olarak
    gider (sabah: yalnız o şubeye bağlı adreslere; haftalık: yöneticilere). Bölümler ekranların para sınıfını izler: bugün
    sabahta kontrol listeleri, onay bekleyenler (0.136.0) ve personel belgeleri, haftalıkta kasa raporları ve kontrol listeleri. Ödemeler, Komisyon,
    Zam'ı "hazır" yapan dilim yabancı e-postayı da sınamalı. Türkiye e-postaları değişiklik öncesi özetlerle
    (sha256) sabit. Bağımsız incelemeden sonra: (1) firmaya giden e-posta yabancı şubenin para dışı kalemlerini (personel
    belgesi, dünkü kontrol listesi; tutar yok) PN09'dan önceki gibi taşımaya devam eder. Kapsamı Türk lirası kasalarına
    daraltmak, Kenya'nın verisi olduğu gün Türkiye çıktısını değiştirirdi ("Tuzla ve Marina bayt bayt aynı"); belge
    düzeltildi, test adı açıkça bekler. (2) Haftalık taban (100; stokta 500) yabancı şubede şubenin parasıyla aynı sayıdır
    (100 KES altı kasa eksiği madde olmaz): taban artırılmaz, yalnız fazladan madde gösterebilir; şubenin kendi tabanı
    0.113.0'dan beri şubenin sayfasından girilir. (3) Ödemeler ve Faturalar işletme geneli ekran olduğu için "hazır" olsalar da yabancı özete
    girmez; açmak ayrı karar. Bilinen üç küçük eksik (Günlük işler'deki yersiz "adres yok" uyarısı, düşen yabancı e-postanın
    kaleminin firmanınkinde yinelenmesi, hiçbir e-postaya girmeyen eski ödeme kalemi) 0.109.2'de kapandı.
  - **PN10:** yabancı şubede kasadan çıkan ve harcama kartları şubenin para biriminde açık (yazım yolları zaten şubenin
    parasıyla yazıyordu); kesirsiz parada küsurat, yabancı görünümden işletme geneli kayıt, başka para birimli şubenin kaydı
    ve fiş fotoğrafı reddedilir. Dışa aktarım ayrı kitapla (yalnız hazır ekranların sekmeleri, şubenin para biçimi);
    Türkiye'nin kitabı o yoldan geçmez. Kapalı kalanlar: hatırlatıcı, zayi, mal girişi, fiyat, fatura, tedarikçi, Paraşüt
    kartları, muhasebe paketi, sesli fiş. "Tümü"den seçilen Nairobi hatırlatıcısının "ödendi" kartının ₺ sızıntısı kapandı.
    Sohbetteki fiş okuması şubenin para biriminde ve yabancı kartta fiş fotoğrafı açık (0.110.0). Bağımsız
    incelemeden sonra iki kapı eklendi: etkin kasası olmayan yabancı şube seçiliyken kart işletme geneline düşmez;
    tanınmayan para birimli şubede tutarlı kart açılmaz. Kapsam dışı bulunan, yabancı şubede vardiya kartının
    part-time ücret farkını "₺" ile yazması 0.105.15'te kapandı.

  - **PN11:** muhasebeci kitabının sütun adları, dili, tarih ve para biçimi şubenin profilinden; rakam yalnız kasanın gün
    sonu Z'lerinden (kasa raporu ve elle yazılan ay bilgisi girmez). Önceki gün iadesi iadenin ayında ayrı satır. Stok çıkışı adetle, tutarsız.
    Türk lirası şubesi bu uçtan 409 alır, kendi muhasebe paketini kullanır.
  - **PN15:** yurt dışı çalışana SGK belgesi sunucuda da reddedilir; önceden kayıtlı olanı silinmez, türüyle düzeltilebilir.
  - **PN16:** karaoke eylemleri karaokenin şubesine, Ödendi ve Geri al kaydın şubesine ve seçili şubeye para kapısı
    uygular. "Adreslerin hepsi öbür şubeye bağlıyken sabah işi kısmen sayılmasın" maddesi uygulanmadı: PN09'dan beri yabancı
    şubenin özeti kendi e-postasıyla gider, uyarı yalnız Türk lirası şubesinin gitmeyen haberi için doğar; susturmak gerçek
    bir kaybı gizlerdi (MANTIKSIZLAR.md).
  - **PN14:** kilit `for key share` (yalnız ülke ve para birimi değişiminin kilidiyle çakışır; günlük yazımlar birbirini
    beklemez). Gün alımında ayrı sorgu açılmadı, var olan para birimi okuması kilitlendi; yarışı kaybeden gün 500 değil
    409 `currency_mismatch` alır, kasa yeniden dener. Son ödenenler'in Geri al'ı da aynı kapı ve kilitten geçer.
  - **PN12:** alış fiyatı ürünün bugünkü fiyatıdır (katalog fiyat geçmişi tutmaz) ve KDV hariç sayılır; brüt kâr "kayıtlı
    giderlerle kâr"a girmez; maliyeti bilinmeyen satış ayrı yazılır. Asistanın ay özeti ve dışa aktarım dosyası brüt marjı
    vermez, yerini söyler (yalnız yönetici görür).
  - **PN13:** mağazanın kaçak raporu kafenin reçete ve tahmini stok hesabından değil, onaylı sayımların kasanın beklenen
    stoğuyla farkından kurulur. Onayda **Sıfırla** seçildiyse hiç okutulmayan ürünün beklenen stoğu da kaçaktır (stok 0'a
    çekildiği için sonraki sayımda görünmezdi); Değiştirme'de yalnız sayısı yazılır. Tipe bağlı: Türkiye'deki mağaza (İzmir)
    da bu raporu kendi parasıyla görür. Sesli asistan en çok eksik ve fazla çıkan ürünleri adetle, kaçağın tutarını
    yöneticiye şubenin parasıyla söyler (0.109.0). Ekran yüklenirken kafenin açıklamasının görünmesi 0.110.1'de kapandı.

**Diğer oturuma devir notu (15 Ara 21:15, panelin bulut oturumundan; 16 Aralık'ta güncellendi):** panel
(lafmaliyet) tarafındaki bulut oturumu bitti ve main'e artık dokunmuyor; açık PR'ı, yarım işi, çalışan görevi yok.

- **16 Ara'da ana dal 0.93.1.** 15 Ara'da #489 P10a (0.90.0), #490 Paraşüt testinin kararlılığı (sürüm yok), #492 P10b
  (0.91.0), #494 P11 (0.92.0); yalnız belge #491, #493, #495, #496. 16 Ara'da #498 panel asistanının istek sınırı (0.92.1),
  sonra zincir 15:56–15:57'de tek birleştirmeyle: #500 şube kütüğü okumasının yinelenmesi (0.93.1) → #499 P12 (0.93.0) →
  #497 P10c (0.92.3) → #486 sihirbazın fiş dili (0.92.2) → ana dal.
- **Kenya P12 (kasanın günü) ana dalda** (#499; §0a "Kenya P12"). Oradaki "Canlıda dikkat" geçerli: Kenya kasasının
  `switchDay`'i ve Nairobi'nin Kasa raporu alıcıları kurulmalı.
- **Canlı hata "şube kütüğü okunamadı; seçim Tümü'ye düştü"** (16 Ara, #500, 0.93.1, ana dalda):
  uyanan işlevde sayfanın ilk sorgusu (şube kütüğü) isteğin ilk 60–80 ms'inde CONNECT_TIMEOUT ile düşüyor, sorgunun
  kendi yeniden denemesi de düşüyordu (7 günde 31 kez). Kütük okuması artık bağlantı hatasında 250 ms sonra bir kez daha
  baştan okunuyor (`okumayiYinele`). Bilerek kalan: CONNECT_TIMEOUT'un kendisi (bağlantının 10 sn dolmadan zaman aşımı
  vermesi) çözülmedi; günlükte "[db] şube kütüğü okunamadı (…); yeniden okunuyor" uyarısı izlenmeli, ikinci deneme de
  sık düşüyorsa havuz ve bağlantı ayarı ayrıca incelenir.
  **17 Ara:** ~~CONNECT_TIMEOUT'un kök sebebi~~ ele alındı (**0.94.1**, okanberk-dev/lafmaliyet#502, 17 Ara 06:43'te stokla
  birlikte yayında; bilgi satırı canlıda 06:47'de görüldü; CONNECT_TIMEOUT imzasının kaybolduğu birkaç gün izlenecek,
  sebep o zamana dek kanıtlanmış sayılmaz): her sorgu ve işlem isteğin waitUntil'ine idle_timeout + 0,5 sn eklenir, işlev boştaki
  bağlantılar kapanmadan askıya alınmaz (`src/server/db/canli-tut.ts`; docs/DEPLOY.md § 3 "İşlev askıya alınmadan önce
  havuzun kapanması"). Yayından hemen sonra günlükte örnek başına bir kez `[db] sorgular işlevin ömrüne ekleniyor (`
  ile başlayan satır görülmeli (beklenen `vercel, son an biliniyor`); her yeniden denemeden sonra gelen
  `[db] düşen deneme … ms sürdü …` satırı okunur (CONNECT_TIMEOUT'la ~10 sn: Neon'un gerçek uyanışı; öteki hatalarda
  ≥5 sn: askıdan önce başlamış sorgu; 9 sn'den kısa CONNECT_TIMEOUT: saat sıçraması). Bağımsız inceleme gerekli,
  22:00–03:00 birleşmez, geri dönüş Vercel'in anında geri alması ya da geri alan PR. Sonrası:
  - Yapıldı (0.108.1): şube okumasının önünde `istekAni()` var, ön getirme geçişleri veritabanını okumaz;
    `requestBranchScope` ön getirmenin reddini yutmaz, yeniden fırlatır (yutsa seçim "Tümü"ye düşerdi).
  - Bilgi satırı canlıda hiç görünmezse (iki bağlam da yok) son yedek olarak `after` eklenir; evre değişimi uyarısı
    yazılarak (canli-tut.ts başındaki not).
  - Günlükte saat sıçraması görülürse (9 sn'den kısa CONNECT_TIMEOUT) hızlı düşüşte ikinci bir yeniden deneme ayrıca
    düşünülür (sayılı yeniden deneme testlerini değiştirir).
- **Zamanlanmış görevler:** 19 Aralık'taki "haftalık yenilemede devam" görevi kapatıldı (açmak sahipte); kullanım
  denetimi görevi silindi.

Depolar (hepsi okanberk-dev; sahip hepsinde değişiklik izni verdi, 29 Kas):

| Depo | Ne | Yerel kopya |
| --- | --- | --- |
| `lafmaliyet` | Panel ("Asil yönetim paneli", ladmin; Next.js 16, Drizzle, Postgres, Vercel) | `~/Downloads/lafmaliyet` |
| `lafpos` | Kasa (AsilPOS; Windows programı) ve AsilPOS Uzaktan (lafpos.laffogato.net) | `~/Downloads/` altında `lafpos` |
| `laffogato` | Site laffogato.net ve mobil uygulamanın arka ucu | `~/Downloads/asilpos-worktrees/site-main` |
| `lafmobil` | Mobil uygulama | `~/Downloads/asilpos-worktrees/mobil-main` |

Başlangıç metni (yeni oturuma yapıştırılır):

```text
Panel (lafmaliyet), kasa (okanberk-dev/lafpos), site (laffogato) ve mobil (lafmobil) depolarında kaldığımız yerden devam et.
~/Downloads/lafmaliyet'te main'e geç, git pull; KALANLAR.md'yi baştan sona, sonra DURUM.md'nin son satırlarını oku.
Önce açık PR'ları sırayla bitir, sonra §0'daki "Sıradaki (16 Aralık planı)"nı sürdür. Kurallar §2'de. Bana sade Türkçe yaz.
```

Yardımcılar `~/Downloads/lafmaliyet-ekler/`: `DURUM.md` (saatli günlük), `panel-birlestir.sh`, `marina-ikiz-secenek-onerisi.md`,
`anahtar-envanteri.md`, `modpos-tuzla/`. Çalışma ağaçları `~/Downloads/asilpos-worktrees/` (yeni iş main'den yeni ağaç; açmadan
`df -h`). `gh` ve `vercel` bu Mac'te açık (kapsam `okans-projects-fcf7250e`); yerel Postgres `postgres://localhost/postgres`
(canlı kopya `lm_yedek_prova`). Kasada ayrıca `AGENTS.md`, `docs/KALANLAR.md`; sitede CLAUDE.md › Çalışma Kuralları.

## 0a. 13–15 Aralık 2026 (bulut oturumu)

Bu oturum bulut kabında çalıştı: `~/Downloads`, `DURUM.md` ve `panel-birlestir.sh` burada yok; günlük yerine bu bölüm
yazıldı. Sahip aynı saatlerde kasa deposunda başka oturumda çalıştığı için bu oturum kasaya yazmadı, yalnız panel.

**Birleşenler (14 Ara, 03:02'den sonra; sahibin 13 Ara izniyle, sırayla):** ana dal 0.70.1'den **0.79.0**'a, son göç
0128'den **0135**'e çıktı. Her birleşmeden sonra canlı yayın ve `/api/health` denetlendi.

| Sıra | PR | Ne | Sürüm | Göç |
| --- | --- | --- | --- | --- |
| 1 | #463 | CI'ın ana işinin süre sınırı 25 → 40 dk | — | — |
| 2 | #455 | Mağaza stok belgelerinin kasa ile sözleşmesi (yalnız belge) | — | — |
| 3 | #466 | Konsol çerezi 12 saatte tarayıcıdan da silinir (öbür oturumun PR'ı; zincir onun commit'ini içeriyordu) | 0.70.2 | — |
| 4 | #451 (#445'i de kapattı) | Kenya şubesi için hazırlık: sabah ve haftalık özet, asistan, dışa aktarım ve muhasebe paketi farklı para birimlerini toplamaz; kasa satışlarının şube ad eşlemesi (bugün görünen değişiklik yok) | 0.70.3, 0.70.4 | — |
| 5 | #467 (#452, #453, #456–#459, #461, #462, #465'i de kapattı) | Barkod okuyucu, perakende kataloğu, stok belgesi, mağaza sayımı ve onayı, mal kabul, ürünler, toplu içe aktarma (KP-21), dosyadan açılış sayımı (KP-48c) | 0.71.0 … 0.76.0 | 0129–0134 |
| 6 | #460 (#454'ü de kapattı) | Hesap sözleşmesi kasanın vergi kodlu KDV dökümüyle eşit; mağaza kasasının önceki gün fişinden iadeleri | 0.77.0 | 0135 |
| 7 | #468 | Sade Vergi bölümü ve şirket tipi | 0.78.0 | — |
| 8 | #469 | Mağaza yetkileri (KP-56) | 0.79.0 | — |

Aynı gün sonra **#470** (konsol sihirbazları, 0.80.0) ve **#471** (mağaza paketi, 0.81.0, tek commit olarak, 18:36) birleşti;
ana dal **0.81.0**, son göç yine 0135.

**Birleşenler (15 Ara, 03:05'ten sonra; sahibin 14 Ara 23:20 izniyle, öbür oturumun #473'ü dahil, sırayla):** ana dal
0.81.0'dan **0.84.0**'a, göç yok (son göç yine 0135). Dallar birleşmeden önce zincirlendi: #472 #473'ü, #474 #472'yi, #475
#474'ü aldı; sürüm, sürüm notu, KALANLAR ve iki testin sızıntı kapısı izin listesi çakışmaları dalda iki tarafıyla çözüldü,
her birinin CI'ı yeşil geçti. Birleşik ağaçta (`CSP_ENFORCE=1` derlemesi) kamera (71), sayım onayı (84) ve mağaza KDV'si
(175) tarayıcı denemeleri hatasız koştu. Her birleşmeden sonra canlı yayın ve `/api/health` denetlendi; canlıda WebAssembly
dosyası 200 `application/wasm`, `'wasm-unsafe-eval'` yalnız mağaza okutma adreslerinde (Panel, Stok özeti ve girişte yok).

| Sıra | PR | Ne | Sürüm |
| --- | --- | --- | --- |
| 1 | #473 | Mağazanın KDV'si (öbür oturumun PR'ı) | 0.82.0 |
| 2 | #472 | Stok özeti'nin İngilizce tekil biçimleri | 0.82.1 |
| 3 | #474 | KP-24b: sayım onayında farkın para değeri (yalnız yönetici) | 0.83.0 |
| 4 | #475 | KP-47b: mağaza ekranlarında kamerayla barkod okutma | 0.84.0 |

Birleşmelerden sonra ana dalın CI'ı `tests/parasut-esitleme-db.test.ts`'in bir testinden kırmızıya döndü: kod değil test
kurgusu (kayıt "35 gün önceki ayın 10'u", e-fatura "3 gün önce"; eşleşmenin ±31 gün kuralını üç yılın 772 gününde aşıyordu,
6–14 Aralık tesadüfen geçti). Düzeltme okanberk-dev/lafmaliyet#477 (yalnız test): kayıt e-faturanın önceki ayının son günü,
komşu testle birlikte e-fatura imleci dün (imleçsiz ilk eşitleme yılbaşından başladığı için ikisi Ocak'ta da düşerdi);
saat kaydırılarak 2027'nin 147 gününde denendi.

Birleştirmeden önce ana dal (#463, #455, #466) zincirin beş dalına baştan sona sırayla alındı, hepsinin CI'ı yeniden yeşil
geçti. Her PR'ın ayrıntısı kendi kaydında (§1).

**Mağaza paketi (14 Ara 18:36'da birleşti, ana dal 5ded7934):** dal `magaza-paketi` (taban ana dal 0.80.0, #470),
okanberk-dev/lafmaliyet#471, sürüm **0.81.0**, göç yok. Altı dal ayrı ağaçlarda yazıldı, her biri bağımsız incelendi ve
bulguları düzeltildi; sonra bu sırayla merge commit ile tek dala alındı. Çakışma yalnız son dalda (MAGAZA-STOK.md §8, `tests/perakende-katalog.test.ts`'in sızıntı
kapısı); iki taraf birlikte tutuldu. Asistanın bilgi tabanı yeniden üretildi. Tuzla ve Marina: kasanın menü yanıtı, zil,
kasa, vardiya ve stok sayfalarının şube sorusu bugünkü gibi; bilerek değişenler: Aylık harcamalar'da yazılamamış şirket kartı
harcaması varsa uyarı çıkar, şirket tipi "şahıs" seçilirse Ödemeler'in vergi kartları değişir (firma geneli).

| Dal | Ne (bu PR'da yapıldı) | Bilerek kalan |
| --- | --- | --- |
| `vergi-sablon-sirket-tipi` | Ödemeler › Yeni hatırlatıcı'nın yıllık vergi kartları şirket tipine göre: şahısta kurumlar vergisi yok, gelir vergisinin iki taksidi var; limited, anonim ve seçilmemişte bugünkü liste | — |
| `kategorisiz-kart-harcamasi` | Aylık harcamalar'da yazılamamış şirket kartı harcaması uyarısı (neden, tutar, "Kasada aç"); yalnız okur, hiçbir toplam bu listeyi okumaz | ✓ 14 Ara tarayıcıda bakıldı (ana dal, Marina seçili ve "Tümü", 320/768/1280 px): başlık sayıyı ve toplamı (1.325,75 ₺) doğru yazar, kategorisiz ve "panelde yok" nedenleri ayrı, iki "Kasada aç", taşma yok, sayfa hatası yok |
| `magaza-secici-kapsami` | KP-56'nın şube seçicisi: kasa, vardiya ve stok sayfalarının şube sorusu `gorunurSubeler`'den (şubesiz personele mağaza çıkmaz); stok sayfalarında yalnız ekranın açık olduğu şubeler (mağaza kimseye çıkmaz), tek kafede soru yok | ✓ 14 Ara ana dalda (5ded7934) elle koştu: `scripts/magaza-yetkileri-e2e.ts` 119 denetimin hepsi geçti (şubesiz personelin kasa, vardiya ve dört stok sayfasındaki sorusu çerezli ve çerezsiz, 320 px'te taşma ve 44 px) |
| `magaza-belge-bildirimi` | Sayım onayı bildirimi: onay bekleyen sayım ve tamamlanmayı bekleyen stok çıkışı zilde ("Onaylar") ve telefonda (Onay bildirimleri); alıcı yönetici ve o mağazanın müdürü; kafe zili aynı | — |
| `magaza-menu-ucu` | KP-22'nin panel payı: perakende şubede kasanın menü ucu kataloğu `r<id>` kalemleriyle verir, katalog yazımları menü işaretini aynı işlemde oynatır; kafe yanıtı ve sabit testleri aynı. Türkiye'deki mağazanın ürünleri gönderilmez (`kdv_yok`; 0.82.0'dan beri mağazanın KDV'siyle gönderilir) | — (KP-22'nin kasa payı kasa #368 ile kasanın ana dalında) |
| `magaza-stok-ekrani` | KP-24a: Stok özeti ekranı (`/panel/magaza/stok`; yönetici değerle, müdür değersiz, personel açamaz) | KP-24b (sayım onayında farkın para değeri; sonra yapıldı: dal `kp24b-fark-degeri`, okanberk-dev/lafmaliyet#474, aşağıda). ✓ 14 Ara tarayıcıda bakıldı (KES mağazası, yönetici ve müdür, 320/768/1280 px): taşma yok, dokunmatik hedefler 44 px, değer yalnız yöneticide, "₺" yok; İngilizce metinlerde "1 products" gibi çoğul hatası bulundu, 0.81.1 ile düzeltildi |

**Mağaza KDV'si (14 Ara; okanberk-dev/lafmaliyet#473, sahibin izniyle 15 Ara gece turunda birleşti):** dal `magaza-kdv`,
taban ana dal 5ded7934 (0.81.0, #471 birleşti), sürüm **0.82.0**, göç yok.

| Dal | Ne (bu PR'da yapıldı) | Bilerek kalan |
| --- | --- | --- |
| `magaza-kdv` | Sahibin 14 Aralık kararı: mağazanın KDV'si. Şube ayarı `magaza.kdv` (yalnız mağaza; Ürünler ekranının başında yönetici ve o mağazanın müdürü, Şube ayarları'nda yalnız yönetici), seçim aynı işlemde yalnız o mağazanın menü işaretini oynatır. Ürünün `vergi_kodu`'su Türkiye'de oranın kendisi (20, 10, 1, 0), ürün formunda "KDV oranı" alanı, toplu işlemde "KDV oranı ata", içe aktarmada boş hücre değiştirmez ve vergi kodu olduğu gibi karşılaştırılır (mağazanın oranına eşit kod da yazılır, "-" temizler; ürün formu ve toplu işlem gibi; Türkiye'de "%20" ve "20%" 20 okunur). Türkiye kalemi yalnız `kdv` taşır, `taxCode` gitmez; Kenya'nın kalemi değişmedi (seçilmemişse B). Seçim kasanın kendi varsayılanından (Türkiye %10, Kenya B) farklıysa ekran kasada açılan ürünün onunla başladığını, Türkiye'de %1 seçilince kasanın formunda %1 olmadığını söyler. Oran tablosu yalnız panelin (`src/lib/perakende/vergi.ts`, 14 Aralık 2026 tarihli kaynak notu; kasanın profiline giden `ULKELER` değişmedi). Tuzla ve Marina: menü yanıtı, ETag, bağlantı yanıtı ve profil kilidi bayt bayt aynı (sabit test seçim sonrası da koşar) | Tarayıcı denemesi elle koşulur (CI'da yok): `scripts/magaza-kdv-e2e.ts`, 175/175 (predeploy, `next build`, port 3931). Türkiye mağazasının ÖKC'sinde her oranın (özellikle %1) departmanı kasa tarafında kurulur (kasa payı). Oran tablosu elle güncellenir |

**Sahibe sorular (hepsi varsayımla ilerledi; yanıtlar yalnız ayar, kural ve metin değiştirir):**
- KP-21 toplu içe aktarma: 7 soru (§1'deki kayıt).
- KP-48c dosyadan açılış sayımı: (1) sayım zamanı sütunu zorunlu mu (varsayım: evet); (2) katalogda olmayan barkod yazılmasın
  mı (varsayım: yazılmaz, nedeniyle listelenir); (3) sıfır adetli satır yazılmasın mı (varsayım: yazılmaz); (4) yalnız açılış
  sayımı mı (varsayım: evet).
- Sade Vergi: şirket tipi ve ortaklık; tahminin dayandığı ciro; karaoke box ve ortak adına alınan faturalar; Ödemeler'e tutar
  yazılsın mı; kâr vergisinin gösterimi; yurt dışı internet reklamının stopajı; Ocak'ta devreden KDV (ayrıntı §1, docs/VERGI.md).
  **Kaynak bekliyor:** şahsın geçici vergi oranı %15 (muhtemel, ekranda notla); SGK prim ödeme günü (doğrulanamadı, ekranda
  yazılmaz); yurt dışı hizmetin KDV oranı (kalemin kendi oranı kullanılıyor).
- KP-56 mağaza yetkileri: (1) müdür ürün ve fiyat yönetsin mi (varsayım: yönetir); (2) kör sayımda kapsam dışı ürünün adedi
  personele açık mı (varsayım: açık); (3) pasif mağazanın personeli oturumsuz mu (varsayım: evet); (4) şubesiz yeni hesap
  kuralının okuması; (5) farkın ve stoğun para değeri (varsayım: yalnız yönetici, KP-24).

**Açık kalanlar:** Vergi: Ocak'ta 2027 kural dosyası (§6 Takvim). Mağaza paketinden bilerek kalan KP-22'nin kasa payı
kasa #368 ile kasanın ana dalında. Şube seçicisinin tarayıcı adımı, Stok özeti'nin telefon ve tablet görünümü ve kart uyarısının görünümü 14 Ara'da
bakıldı (tablonun son sütunu).

**KP-24b (sayım onayında farkın para değeri, yalnız yönetici) yapıldı:** dal `kp24b-fark-degeri` (ana daldan, 0.81.0 üstüne),
sürüm **0.83.0** (okanberk-dev/lafmaliyet#474, 15 Ara'da birleşti), göç yok. Yönetici sayım ekranında ve onay penceresinde eksiğin, fazlanın ve net
değeri (Sıfırla seçiliyse sıfırlanacakların değeri ve sıfırlama dahil net) bugünkü alış maliyetiyle görür; müdürün yanıtı ve
sorgusu maliyetsiz; sayım ekranı para sınıfında `hazir` (KES mağazasında açık). İki bağımsız incelemenin bulguları işlendi.
Satır kararı `ret` olan sayılmayan satır 0.96.1'den beri (PN15) ayrı sayılır.

**KP-47b (mağaza ekranlarında kamerayla barkod okutma) yapıldı:** dal `kp47b-kamera` (ana daldan, 0.81.0 üstüne), sürüm
**0.84.0** (okanberk-dev/lafmaliyet#475, 15 Ara'da birleşti), göç yok. Sayım, mal kabul, stok çıkışı ve Ürün bul ekranlarının okutma
kutusunda "Kamerayla okut": arka kamera; tarayıcının kendi okuyucusu EAN-13'ü tanıyorsa o, yoksa `barcode-detector` 3.2.6
(MIT; WebAssembly dosyası panelden sunulur, `public/barkod/`). Okunan kod klavye okuyucusuyla aynı yoldan işlenir, ekranın
reddi pencerede görünür. CSP'ye `'wasm-unsafe-eval'` yalnız bu dört adreste; izin şubeye değil adrese bağlı (kafe seçiliyken
bu adresler yalnız kapıyı gösterir) ve belgeye bağlı (yumuşak geçişle gidilen öbür ekranlarda sekme yenilenene dek sürer;
`docs/BARKOD.md`, `docs/DEPLOY.md`). İki bağımsız incelemenin 12 bulgusu işlendi; tarayıcı denemesi `npm run barkod:kamera`
71 denetim, KP-47a'nınki 200/200. **Cihazda denenecek** (`docs/BARKOD.md` elle deneme listesi): Android Chrome'da tarayıcının
kendi okuyucusu ve geri hareketinin pencereyi kapatması, iPhone Safari'de yenilemeden sonra "Kamerayı başlat" ve ses.
İncelemenin bulduğu yerel veritabanı kapısı zaafı (düzenli ifade `postgres://localhost@uzak.ornek.com/x`'i yerel sayıyordu)
sekiz tarayıcı denemesi betiğinde daha vardı: on betik ortak `isLocalDbUrl`'e (`scripts/test-db.ts`) bağlandı, dal
`e2e-yerel-kapi`; `tests/yerel-veritabani-kapisi.test.ts` kapıyı ve yeni betiklerin onu kullanmasını denetler.

**Türkiye ve Kenya ayrımı (sahibin 15 Aralık kararı: "Türkiye ve Kenya ayrı, mağazalarda ona göre ayrım yap"):** dal
`tr-ke-ayrimi` (ana daldan, 0.84.0 üstüne; P8 temeli #478 dala alındı), sürüm **0.84.1** (okanberk-dev/lafmaliyet#479, sahibin
izniyle 15 Ara 11:12'de birleşti; canlı yayın hazır, `/api/health` 200), göç yok. Koşul hep şubenin ülkesinden (`branches.country`),
arayüz dilinden değil; tek kural `src/lib/perakende/vergi.ts` `kraAlanlariVar` (KRA alanları) ve şube tarafında
`ayarKartiTipteAcik` / `ekranParadaAcik`. Mağaza ekranlarının tarandığı beş bölgede (ürün, içe aktarma, stok belgeleri,
şube düzeyi, ortak kütüphane) 29 bulgu çıktı, 26'sı doğrulandı ve işlendi; iki bağımsız incelemenin bulguları da.

| Ne | Türkiye mağazası | Kenya mağazası |
| --- | --- | --- |
| Ürün formu | KRA bölümü yok; kayıt KRA alanlarını hiç göndermez (kayıtlı değer silinmez) | aynı (KRA bölümü, B/C/A) |
| Liste ve toplu işlem | "Sınıflandırma kodu ata" düğmesi ve türü yok | aynı |
| Sunucu | yeni ürüne ya da değişen alana dolu KRA değeri "Vergi dairesi (KRA) alanları yalnız Kenya mağazasında kullanılır"; toplu sınıflandırma reddedilir; boşa çekmek ve eski değerli ürünü kaydetmek serbest | aynı |
| Katalog dosyası ve içe aktarma | KRA sütunları yok, yüklenen dosyadaki KRA sütunları "Yok sayılan sütunlar"; vergi sütunu "KDV oranı" / "VAT rate" (eski "Vergi kodu" okunur; ek eş adlar `kdvorani`, `vatrate`), değer "%20"; yüzde biçimli hücre (0,2) ve "20,00" oran okunur | aynı |
| İşlem ve ürün geçmişi | "KDV oranı", toplu özet "%20" | "vergi kodu" (aynı) |
| Mal kabul belge no örneği | gümrük beyannamesi ve e-Fatura biçimi | aynı (24KE…, INV-…) |
| Şubeler, Ayarlar özeti, Şube ayarları | Paraşüt çipi ve özeti var | Paraşüt çipi, özeti ve "aynı" bağı yok (iki uçta da sunucu reddeder; kayıtlı bağ okunur, ayrılabilir) |
| Zil | aynı | kasa raporu satırları 0.85.0'dan beri şilinle (P8; önce yoktu); Paraşüt eşitleme ve eşleştirme satırları yok |
| Personel belgeleri, POS kartı | aynı | SGK işe giriş beklenmez; Türk bankası örneği ve yemek kartlı POS ipucu yok |
| Yardım | mağazanın kendi Yardım'ı (0.137.0), Türkçe; kasa raporunun soruları altında | mağazanın kendi Yardım'ı (0.137.0), İngilizce; yazarkasa ve kafe anlatımı yok |

Denemenin bulduğu eski bir düzen hatası da giderildi: Şubeler listesinde çok özelliği kapalı mağazanın "Kullanılmıyor"
etiketi tek satırda kalıp 1280 px'te ekranı 2004 px'e taşırıyordu, artık alt satıra geçiyor. Tuzla ve Marina'da hiçbir şey
değişmedi (sabit testler ve zilin sabiti aynı). Tarayıcı denemesi elle koşulur (CI'da yok):
`scripts/magaza-tr-ke-e2e.ts`, 150/150 (predeploy, `next build`, port 3932; 320, 768 ve 1280 px). **Bilerek kalan:** Kenya'nın Banka POS kartındaki "Kasa
raporu e-postasında görünür" cümlesi (0.85.0'dan beri doğru); zildeki "Paraşüt'ten N yeni fatura" satırı (0.87.0'dan
beri P8'in zil süzgeciyle Kenya'da düşer: Faturalar orada kapalı); Türkiye'de tekil düzenlemeyle KRA alanını boşa çekmek serbest
(toplu sınıflandırma reddedilir; sertleştirme sahibin kararıyla). SGK türünde belge, içe aktarmanın geri alması ve iki vergi
sütunlu dosya 0.96.1'de (PN15) kapandı. (Kenya personelinin Yardım'ındaki kafe işleri 0.137.0'da kalktı: mağazanın kendi Yardım'ı.)
Bu makinedeki Postgres 14'te `tests/iade-kafe-sabit-db.test.ts` veritabanı açarken `locale_provider` seçeneği yüzünden
düşer (bu işle ilgisiz; CI'ın Postgres 16'sında geçer).

**Kenya P8 (para birimi programının P8 adımı; 15 Ara, sahibin "kalanlardan devam et" turu):** Kenya şubesinde (KES)
Kasa raporu, Bugün, zil, asistanın tutar metinleri, sesli asistan ve gün sonu e-postaları şubenin para biriminde. Dört PR
(mobil para ayrıca, aşağıda) sırayla zincirlendi (her biri öncekinin üstünde); temel #478 09:53'te, #480–#482 11:44–12:05 arasında sırayla
birleşti; her birinden sonra canlı yayın ve `/api/health` denetlendi. Öbür oturumun #479'u birleşince ana dal zincirin baştan sona hepsine
alındı, çakışmalar iki tarafıyla çözüldü. Göç yok. Tuzla, Marina ve "Tümü" bayt bayt aynı (para altınları değişmeden
geçiyor). Parayla ilgili iş olduğu için ayrı bağımsız inceleme yapıldı; iki bulgusu (yazarkasa tutarında küsurat ve
yabancı şubede "kafe kapalıydı" bildirimi) #480'de kapandı.

| Sıra | PR | Ne | Sürüm |
| --- | --- | --- | --- |
| 1 | #478 | P8 temeli: kasa raporu, Bugün, zil, asistan ve gün sonu e-postasının ortak tutar yardımcıları para biçimini dışarıdan alır (çıktı değişmez) | — |
| 2 | #480 | Kasa raporu ekranı ve e-postası KES'te; onaya giden istekler ve "kafe kapalıydı" bildirimi yabancı şubede kapalı (yönetici Kasa raporundan düzeltir ve işaretler); KES kuruşsuz | 0.85.0 |
| 3 | #481 | Bugün: yabancı kafede hazır, tutarlar şubenin parasıyla; mağazada parasız | 0.86.0 |
| 4 | #482 | Zil, asistanın Bugün özeti / bekleyen işler / gün sonu araçları, sesli asistanın okuduğu tutarlar, gün sonu e-postaları | 0.87.0 |

Zilin genel süzgeci: satır, hedef ekranı seçili şubenin tipinde ya da para biriminde kapalıysa düşer ("Tümü"de, online
kanalda ve Türkiye kafelerinde bir şey düşmez). Kenya mağazasında zilin kasa raporu satırları şilinle gelir ve Banka POS
kartındaki "Kasa raporu e-postasında görünür" cümlesi doğru oldu (yukarıdaki ayrım tablosu buna göre düzeltildi). Kenya personelinin
Yardım'ı 0.137.0'dan beri mağazanın kendi Yardım'ıdır.

**Mobil para (M-Pesa) ayrı satır (P8'in kalan parçası):** dal `p8a3-mobil`, okanberk-dev/lafmaliyet#484, sürüm
**0.88.0**, göç **0136** (yalnız ekler; `cash_reports.mobile_money`); 15 Ara 13:05'te birleşti. Bağımsız incelemenin iki
orta bulgusu PR'da kapandı (Diğer eksiye düşmez; özellik kapalıyken kayıtlı pay korunur). Sahibin "önerdiğin gibi ilerle" kuralıyla öneri C
seçildi, soru beklenmedi: alan Diğer'in İÇİNDEKİ M-Pesa payı (hesap sözleşmesindeki gibi), hiçbir toplama ayrıca girmez;
formda yalnız şubede mobil para özelliği açıkken (Kenya mağazası), 0 ≤ mobil ≤ Diğer, KES kuruşsuz; raporda, e-postada ve
değişiklik geçmişinde "Mobil para" satırı, Diğer onu düşülmüş hâliyle. Mobil para yoksa bütün çıktılar bugünkü gibi.
AsilPOS'un otomatik raporunun alanı ödeme satırlarından doldurması P12'de geldi (§0a "Kenya P12"). Katalogdaki mobil para özelliği
0.94.2'den beri "Bugün çalışıyor" (kasada işlem kodu elle yazılır). Canlıda alanın görünmesi
için Kenya mağazasında Şube ayarları › Özellikler'de "Mobil para (M-Pesa)" açık olmalı.

**P8'in bıraktıkları (16 Aralık'ta dağıtıldı):** otomatik kasa notu, açılış notu ve düzeltme metninin para birimi P12'de
kapandı. Fotoğraf okuma istemi, sesli okunuşta para adları ve iki fark sözcüğü yardımcısı PN-K'de (0.94.7), haftalık özetin kasa
geçmişi PN09'da (0.95.2) bitti; kasa farkı toleransı sahipte (§0 "Kapsam kararları"). Onaylar ve Teslim defteri 0.136.0'da
şubenin para birimine geçti (M-P6): personelin istekleri yabancı şubede de gönderilir.

**Kenya P9 (açılış kapısına KES):** dal `p9-kes-acilis`, okanberk-dev/lafmaliyet#487, sürüm **0.89.0**, göç yok; 15 Ara
14:24'te birleşti. Yeni şube sihirbazında Kenya seçilir: şube Kenya şiliniyle açılır, dil İngilizce, perakendede
M-Pesa önerilir, işletme adı ve fiş başlığı zorunlu. Kapının mekanizması ileride eklenecek para birimi için duruyor
(testler kapıyı geçici daraltarak sınıyor). Ülke kilidine "kurulu kasa" eklendi: kasası kurulu şubenin ülkesi ve para
birimi değişmez (önce kasa serbest bırakılır). Para birimi değişen düzenlemede şube satırı kilitlenir; para kaydı ve
kullanımdaki kasa işlemin içinde yeniden sorulur. Tuzla ve Marina Kenya yapılamaz (siteye bağlı şube kilidi; DB
testiyle sabit). **Kenya kafesinin kasa menüsü** yalnız şubenin kendi fiyatıyla gider: kalemin lira tabanı kasaya şilin
diye gitmez, kendi fiyatı olmayan L boyu düşer. Ürünler ve Fiyatlar o şubede kapalı olduğundan (P10) Kenya kafesinin
menüsü bugün boş gelir; mağazanın menüsü kendi kataloğundan, şilinle gelir. **Uzaktan'ın fiyat ucu** para birimi lira
olmayan şubede fiyat okumaz ve yazmaz; bağımsız incelemenin bulgusu PR'da kapandı. **KP-51 denetlendi:** Kenya
şubesinde Paraşüt, e-Fatura ya da muhasebe bağı istenmiyor; eksikliği uyarı, zil, e-posta ya da sağlık hatası üretmiyor;
kod gerekmedi. Tuzla, Marina ve "Tümü" bayt bayt aynı. Tek fikstür değişti (`profil-kilidi.json`): "Tuzla/Marina → Kenya"
denemesi yine reddediliyor, ret metni artık siteye bağlı şube kilidinin metni.

**P9'un bıraktıkları (16 Aralık'ta dağıtıldı):** fiyat eylemlerinin para birimi denetimi, Yeni ürün listesi, hatırlatıcı
tutarı ve içe aktarma taslağının kilidi P10c'de kapandı; para değerli şube ayarı ve kasa işaretlerinin fiyatı gereksiz
çıktı (gerekçe aşağıda "Kenya P10c"). Kurulu kasada iş türü kilidi PN02'de (K-04), ülke kilidiyle ilk kayıt arasındaki
pencere PN14'te (K-05), KP-51'in (b) bilgi kartı PN04'te (K-06).

**Kenya P10a (Genel bakış, Satışlar, Gelir-gider):** dal `p10a-raporlar`, okanberk-dev/lafmaliyet#489, sürüm
**0.90.0**, göç yok; 15 Ara 16:59'da birleşti. Üç ekran "hazır": Kenya şubesinde menüde, komut paletinde ve alt menüde
(Kenya mağazasının telefon alt çubuğunda Vardiya'nın yerine Genel bakış), tutarlar şilinle. **Genel bakış:** POS cirosu
(KDV dahil), günlük ortalama, günlük ciro grafiği, kasa içgörüleri. **Satışlar:** ay bilgisi ve elle satış satırları (ad,
adet, ciro). **Gelir-gider:** salt okunur; ciro, açık gün, şubenin kendi sabit giderleri ve aylık harcamaları, yıl toplamı.
Türk KDV'si, bordro ya da işletme geneli Türk lirası kayıtlarıyla kurulan her şey çizilmez (net satış, kâr, başabaş, ay
sonu tahmini, maliyet hedefi, ödemeler, nakit planı, uyarılar, ayın işleri, ürün eşleştirme, maliyet, komisyon, personel,
kira stopajı, elle yazılan hücreler); üç ekranın başında "Kenya şubesinde KDV hariç rakamlar henüz hesaplanmıyor" notu.
Para dönüşümü yok. Ekranlar "hazır" olduğu için para kapısı (`paraAcikOlmali`) eylemlerini reddetmez; Türk lirası
değer yazan eylemler yabancı şubeyi kendisi reddeder: kâr hedefi, Gelir-gider elle hücresi, satış satırından ürün açma.
Satış satırı, ay bilgisi ve açık gün şubenin kendi satırına şilinle yazılır, KES'te kuruş reddedilir. Bugün'ün "Ayın
işleri Genel bakış'ta" bağlantısı Kenya'da yok. Tuzla, Marina, online ve "Tümü"nün sunucu çıktısı taban dalla aynı (Kenya
verisiyle ve verisiz 135 karşılaştırma); para altınları ve fikstürler değişmedi. Ayrıntı docs/PARA-BICIMI.md › P10a.
Bağımsız inceleme yüksek güvenli bulgu çıkarmadı; düşük güvenli notları aşağıda.

**P10a'nın bıraktıkları (16 Aralık'ta dağıtıldı):** Gelir-gider elle hücresinin Kenya'nın sabit gider satırına lira
yazabilmesi P10b'de, Satışlar'da AsilPOS ay satırlarının salt okunurluğu P12'de kapandı. Değersiz personel sütunu PN04'te
(K-16; P10c'den beri Kenya şubesine personel yazılamıyor). Genel bakış'ın dışa aktarımı Kenya'da kapalı: PN10.

**Kenya P10b (Sabit giderler, Aylık harcamalar, Zayi & ikram, Kayıp önleme):** dal `p10b-raporlar`,
okanberk-dev/lafmaliyet#492, sürüm **0.91.0**, göç yok; 15 Ara 19:18'de birleşti. Dört ekran "hazır", tutarlar
şubenin para biriminde (KES kuruşsuz), para dönüşümü yok; Şube karşılaştırma, İşçilik / ciro (P11) ve Kaçak raporu (P12
ve stok) "para"da kaldı. **Sabit giderler:** şubenin kendi kalemleri ve yatırımları; Maaşlar satırı, kira stopajı, başabaş,
işletme geneli kalemler ve "KDV hariç" ibareleri düşer, formda ev sahibi türü, resmi kira, KDV ve stopaj sorulmaz.
**Aylık harcamalar:** şubenin kendi harcamaları; fatura kartları, cari borç ve işletme geneli düşer. **Zayi & ikram**
(kafede): kayıtlar adetle, AsilPOS satırlarının menü değeri şilinle; malzeme maliyeti (Türk lirası reçete) düşer, personelin
geç kayıt ve silme isteği 0.136.0'dan beri Onaylar'a gider. **Kayıp önleme:** kasa farkı, kör sayım, iptal, ikram ve
indirim şilinle; zayi ve ikram maliyeti düşer. Eylem kapısı `ayniParaKaydi` (`src/server/para.ts`): kaydın şubesinin para
birimi seçimin para birimiyle aynı olmalı (Türkiye ya da "Tümü" seçiliyken Kenya kaydına lira, Kenya seçiliyken Türkiye ya
da işletme geneli kayda şilin yazılmaz). Türkiye'ye özgü gider alanları Kenya kaydında reddedilir. Gelir-gider elle hücresi
Kenya'nın sabit gider satırına hiçbir seçimde yazmaz. Kenya kalemi Ödemeler'e hatırlatıcı olmaz: aday listesinde yok, elle
kurulmuş istek reddedilir, hatırlatıcının ad eşleşmesi yalnız lira kalemlerine bakar. "Tümü"de Aylık harcamalar'ın
yazılmamış kart harcaması uyarısı ve Zayi'nin AsilPOS ikram araması Kenya kasasını atlar. Tuzla, Marina, online ve
"Tümü"nün sunucu çıktısı taban dalla aynı (dokuz sayfa, dört rol, Kenya verisiyle ve verisiz 2 × 320 karşılaştırma). Ayrıntı
docs/PARA-BICIMI.md › P10b. Bağımsız inceleme üç bulgu çıkardı (Ödemeler kapısı, "Tümü"de kart harcaması ve ikram), üçü
aynı PR'da kapandı.

**P10b'nin bıraktıkları (16 Aralık'ta dağıtıldı):** sabit gider durdurma ve silme, yatırım silme kapısı ve "Personel
giderleri 0 KES" kartı P10c'de kapandı; harcamanın KDV alanına yabancı şube ve kuruş kapısı, sabit gideri aylık harcamaya
çevirmenin elle hücreleri ve Kenya kaleminin eski `fixed:` hücresi gereksiz çıktı (gerekçe "Kenya P10c"). Menü başlığı
"Giderler & maaşlar" aynı kalır (S-12). Zayi ve ikram maliyeti ile ikram içgörüsü koşula bağlı (K-23: yabancı para birimli
kafe). Asistanın ve MCP bağlantısının bu ekranlara ait araçları PN08'de.

**Kenya P11 (KDV hariç ciro ve kayıtlı giderlerle kâr):** dal `yabanci-kdv`, okanberk-dev/lafmaliyet#494, sürüm **0.92.0**,
göç yok; 15 Ara 20:53'te birleşti. Kenya şubesinde Genel bakış'ta "Net satış (KDV hariç)" ve "Kâr / zarar (kayıtlı giderlerle)" kartları,
Gelir-gider'de "Aylık ciro (KDV hariç)" ve kâr / zarar satırları (yıl toplamıyla). KDV hariç ciro kasanın gün dökümündeki
matrahtan (`z.vat[]`, kasanın hesap sözleşmesi §6); dökümü olmayan ya da tutmayan gün ülkenin standart oranıyla
(`ulkeStandartKdv`, şube tipinin vergi tablosundan: Kenya %16), ay günlerin toplamı; Ayarlar'ın Türk oranı yabancı şubeye hiç
uygulanmaz, oranı bilinmeyen ülkede değer yok. Motor (`posNet`) yalnız veri kümesinde `yabanciKdv` varken ayrı yola girer.
Kâr = KDV hariç ciro − Gelir-gider'de gösterilen şubenin kendi sabit giderleri ve aylık harcamaları (`yabanciKar`; işletme
geneli kalem sayılmaz); mal stoğunun değişimi ve bordro dahil değil, ekrandaki not bunu söyler. Kenya'nın günü P12'ye kadar
kabul edilmediği için bugün bütün günler oranla bölünür; döküm gelince kod değişmeden ondan okunur. Tuzla, Marina, online ve
"Tümü" değişmedi (Genel bakış, Gelir-gider, Satışlar, Sabit giderler; 4 rol × 5 kapsam, Kenya verisiyle ve verisiz 2 × 200
çizim ana dalla bayt bayt aynı). Tam DB takımı yerelde 215 dosya geçti. Bağımsız inceleme yüksek güvenli bulgu çıkarmadı; düşük önemli notu: şilin kuruşsuz gösterildiği için ekranda "net ciro − giderler" kârdan 1 birim farklı görünebilir (hesap iki ondalıkla). CodeQL'in test yardımcısındaki kaçırma uyarısı aynı PR'da kapandı. Ayrıntı docs/PARA-BICIMI.md › P11.

**P11'in bıraktıkları (16 Aralık'ta dağıtıldı):** yabancı mağazada brüt marj perakende alış fiyatıyla PN12'de; ay sonu
tahmini, kâr hedefi (`YABANCI_KAR_HEDEFI`), başabaş ve İşçilik / ciro ülkeye göre bordroya bağlı, koşulda (K-12b, S-09).
Şube karşılaştırma "para"da kalır (S-10: kur dönüşümü yok). Kart komisyonu PN06'da. Özet e-postaları PN09'da, asistan ve
MCP bağlantısı PN08'de, dışa aktarım PN10'da; muhasebe paketi perakendede kapalı kalır, muhasebeci için aylık Excel PN11'de
(KP-50).

**Kenya P10c (para kapıları):** dal `p10c-para-kapilari` (taban 407a46c5: ana dal 0.92.0 + #486), sürüm **0.92.3**, göç
yok; okanberk-dev/lafmaliyet#497, 16 Ara 15:56'da zincirle ana dala girdi. İş: ana dala girmemiş ikinci P10b kopyasındaki
(`p10b-giderler`, 5cc9744b) para kapıları ana dalla karşılaştırıldı; ana dalda açık olanlar ana dalın koduna göre yeniden
yazıldı, P9 ve P10b'nin bıraktıkları da eklendi. Kural şubenin para biriminden (`anaParaSubesi`, `yabanciParada`), ülke ya da
para birimi sabiti yok. **Yapılanlar:** (1) Para birimi ana para birimi olmayan şube ürünün menüsüne alınmaz
(`setSaleItemBranches`: ürün kartı, Yeni ürün, öneri onayı; P5-Ş1 lira tabanını o şubeye kendi fiyatı diye yazar, P9'dan beri
Kenya kafesinin kasası onu şilin diye satardı); çıkarmak serbest. Şube fiyatı ve sabitleme (`setBranchPrice`,
`applyBranchPrices`, `pinBranch`, `setPanelBranchPrice`) ekran kapısından sonra aynı denetimden geçer. Ürünler'in ve
Onaylar'ın Yeni ürün listesi bu şubeyi önermez; ürün kartının şube listeleri onu yalnız menüdeyse gösterir. (2) Sabit gider
durdurma ve silme, yatırım silme `ayniParaKaydi`'den geçer (kaydın para birimi seçiminkiyle aynı olmalı: Türk lirası
şubeleri arasında bugünkü gibi). (3) Harcamayı geri almada kasa satırı yalnız aynı para birimli şubedeyse bağlanır. (4)
Toplu atama açılış öncesi kayıtları yabancı şubeye atamaz. (5) Para kaydı kilidine tutarlı hatırlatıcı ve ömrü dolmamış
(24 saat) içe aktarma taslağı girdi (`canliTaslakKosulu`; ömrü dolmuş taslak uygulanamaz, atılacak yolu da yok). (6)
Kenya'nın Sabit giderler özetinde boş "Personel giderleri" parçası çizilmez.
**Kopyada olup ana dalda zaten olanlar (alınmadı):** Gelir-gider elle hücresinin anahtar şubesi (`YABANCI_SABIT_HUCRESI`;
kopyanın "boşaltmak serbest"i anlamsız: böyle hücre yazılamaz), sabit gider sürüm silmenin kapısı ve şubenin para
birimindeki geçmişi, kalem silme engelinin şubenin kendi aylarıyla bakması, zayi isteklerinin kapısı, hatırlatıcı ad
eşleşmesi, çevirmenin KES yuvarlaması, harcama ekle, düzelt, sil, geri al kapıları. **Gereksiz çıkanlar:** "para değerli şube
ayarı" kilidi (şubeye bağlı tutarlı ayar yok: şube ayarı grupları alıcı, gün ve bayrak tutar, şubeye bağlı tek sürümlü
ayar POS oranı; nakit toleransı işletme geneli, P12); kasa işaretleri (ürünün lira fiyatı, TL etiketli); Kenya personelinden
etkin ay; çevirmenin ve eski `fixed:` hücrenin yabancı yolu (böyle hücre yok); fiyat satırı iptali ve sabitlemeyi geri
alma (tutar yazmaz); harcamanın KDV alanına yabancı şube kapısı ve KDV'nin kuruş kapısı (yabancı şubenin harcaması Vergi'ye
ve muhasebe paketine girmez, `paraBranchWhere`; Kasa raporu'nun "Kasadan çıkan" penceresi KDV'yi şubenin para biriminde,
küsuratıyla alır ve bağlı harcamaya yazar: kapı o harcamanın geri alınmasını reddederdi). **Bilerek kalanlar:** kilit penceresi (kayıt yazan her yol şube satırını kilitlemeli; büyük iş; PN14), kurulu
kasada iş türü kilidi (para kapısı değil; PN02), KP-51'in (b) bilgi kartı (PN04), menü başlığı (S-12: aynı kalır), ürün kartında yabancı şube satırının
taban fiyatı (T03'te kapandı), toplu atamanın hedef listesi yabancı şubeyi hâlâ gösterir (uygulama reddeder; önizleme
"Tümü" çıktısı aynı kalsın diye değişmedi). Tuzla, Marina, online ve "Tümü": P10b'nin aynılık betiği ürünler, ürün kartı,
fiyatlar, şubeler sayfaları ve menü, fiyat, toplu atama, kasa bağlı geri alma eylemleriyle genişletildi (134 çizim, 52 eylem,
üç durum): Kenya yokken 135 dosya bayt bayt aynı; Kenya şubesi varken eylem sonuçları ve tablolar aynı, fark yalnız
Onaylar'ın yeni ürün listesinden ve yeni ürünün kartındaki şube listelerinden Kenya şubesinin düşmesi (7 dosya, yalnız
çıkan satır). Para altınları ve fikstürler değişmedi. Bağımsız inceleme üç bulgu çıkardı, üçü kapandı: ilk hâlde
eklenen KDV kapısı Kenya kasasının KDV'li harcamasının Aylık harcamalar'da geri alınmasını reddediyordu (kapı kaldırıldı,
yukarıda); kilit ömrü dolmuş taslağı da sayıyordu (önizlenip uygulanmamış dosyası olan kayıtsız mağazanın ülkesi hiç
düzeltilemezdi); sürüm notu sabit gider kapısını "yalnız kaydın şubesi seçiliyken" diye yanlış anlatıyordu. Testler
`tests/para-kapilari.test.ts` (7) ve `tests/para-kapilari-db.test.ts` (6); kilit `tests/sube-tipi-db.test.ts`'de
genişledi (ömrü dolmuş taslak kilitlemez, 23 saatlik taslak kilitler). Ayrıntı docs/PARA-BICIMI.md › P10c.

**Kenya P12 (kasanın günü):** dal `p12-gun-kabul` (taban `p10c-para-kapilari`: P10c, 0.92.3), sürüm **0.93.0**, göç yok;
okanberk-dev/lafmaliyet#499, 16 Ara 15:56'da zincirle ana dala girdi. Kural şubenin para biriminden ve ülkesinden; Kenya ya da KES
sabiti yok, para dönüşümü yok. **Yapılanlar:** (A) kabul kapısı `GUN_KABUL_PARA_BIRIMLERI` artık
`SUBE_ACILABILIR_PARA_BIRIMLERI`'nin kendisi (aynı dizi): şube açılabilen her para biriminin günü kabul edilir. Alım üç
retle: tanınmayan kod 503, uyuşmazlık (alansız gövde dahil) 409, kesirsiz birimde küsuratlı tutar 400 `invalid` + alanın
yolu (`posDayTutarlari`, `kesirAsar`; KDV dökümü hariç); hiçbirinde bir şey yazılmaz. (B1) otomatik kasa raporunun notu,
düzeltmenin ve elle girilmiş rapora yazılan cihaz alanlarının işlem geçmişi günün şubesinin biçimiyle (`day.para`).
(B2) ülkesi TR olmayan şubede (`turkiyeCihaziOf`, Şube ayarları'nın cihaz listesiyle aynı ayrım) gelmeyen Pavo ve yazarkasa
belgesi eksik ya da boşluk sayılmaz, gün sonu fotoğrafı istenmez (`AsilposPhotoNeed.istenmez`; Kasa raporu fotoğraf kartını
çizmez, personelin satırı "fotoğraf istenmez" der); gelirse bugünkü kural. (B3) mobil paralı şubede rapor M-Pesa payını
`payments[].kind = "mobil"`'den yazar (`autoMobileOf`; Diğer'i aşarsa yazılmaz, not söyler; elle düzeltme korunur). (B4)
gün sonu e-postasının cihaz bölümü yabancı şubede yalnız gelen cihazı yazar, hiçbiri yoksa bölüm yok. (C) para sızıntısı
taraması CI'da: `tests/para-sizinti-gun-db.test.ts` (aşağıda). (D) Satışlar'da AsilPOS ay satırları yabancı şubede salt
okunur ("AsilPOS · N gün" rozeti, Düzenle ve Sil yok); Kasa raporu yabancı şube seçiliyken şube sormadan o kasayla açılır
(önceden soru "Tümü"nün listesiyle kurulduğu için Nairobi seçiliyken Tuzla ile Marina soruluyordu; taramanın bulduğu eski
hata). (E) Ayarlar › AsilPOS kartı yabancı kasanın gün satırında Z tutarını
yazmaz (kart Türk lirası biçimiyle çizer), bağlanmayan adlar ve Bağla yerine "Bu şubenin satırları ürüne bağlanmaz (<ülke>
kataloğu ayrı)". Türkiye'nin günü: cihaz bayrağı ve mobil para anahtarı hiç eklenmez; `auto_values`, birleştirme, not,
e-posta ve kart bugünkü gibi. **Aynılık:** para altınları ve fikstürler yeniden üretilmedi; yeni tarama Kenya'nın gerçek
imzalı gününü alıp gün sonu işini koşturduktan sonra para altınının Kenya denetimini aynı beklentiyle koşar (Tuzla, Marina,
"Tümü" çıktıları Türkiye altınıyla bayt bayt aynı). Ek aynılık betiği (taban 7d67977c ile dal; Kasa raporu üç günle,
Satışlar iki ayla, Genel bakış, Gelir-gider, Bugün, Ayarlar; yönetici × Tuzla, Marina, online, "Tümü"; müdür ve personel
× kendi şubesi; yok, verisiz, verili ve "kabul" durumları, 57 dosya × 4): Kasa raporu, Satışlar, Genel bakış, Gelir-gider ve
Bugün bayt bayt aynı; Ayarlar'da fark sürüm satırı ve veritabanı boyutu göstergesi (ortam), "Tümü"de ayrıca planlanan
düzeltme: AsilPOS kartının Nairobi gün satırında "777.777 ₺" artık yok; "kabul" durumunda "Tümü"nün işlem geçmişi ve
AsilPOS kartının Nairobi bölümü kabul edilen günün tutarsız satırlarını gösterir (tabanda gün 503 ile reddedilir).
**Canlıda dikkat:** kasada bekleyen Kenya günleri (503 ile saatte bir,
kasa üstel bekler) kapı açılınca ilk denemede kabul edilir ve sayılan gün olur: birleştirmeden önce Kenya kasasının
`switchDay`'i (Ayarlar › AsilPOS) doğru olmalı; geçiş gününden önceki günler kabul edilir ama kasa raporu yazmaz. Küsuratlı
şilin gönderen kasa 400 alır (kasa 400'ü park eder: kasanın KES'i tam sayı göndermesi gerekir, sözleşmede öyle).
**İnceleme (16 Ara, iki yönden bağımsız):** ciddi bulgu yok; Türkiye çıktısı değişmiyor, kodda ülke ya da para sabiti yok.
Düzeltilenler (her biri önce düşen bir testle): şirket kartı harcamaları küsurat denetimine girdi (`posDayTutarlari`;
Aylık harcamalar'a yazılan küsuratlı KES kaydı sonra düzenlenemezdi); Kenya kart harcamasının "elle girilmiş eşi" artık
işletme geneli (Türk lirası) giderlerde aranmıyor (`twinCandidates`); yeni mobil para elle düşürülmüş Diğer'i aşarsa
yazılmıyor, kayıtlı değer korunuyor (`mergeAuto`; yazılsaydı sonraki her elle kayıt "Mobil para Diğer'den büyük olamaz"
ile reddedilirdi); yöneticinin Kasa "Nasıl çalışır?"u Kenya'da Pavo fişini istemiyor, fotoğraf ucunun etiketi o şubede
boş; sızıntı taraması "lira" ve "TRY"yi de arıyor; belgeler kasanın 409 `currency_mismatch` davranışını doğru anlatıyor
(park etmez, günde bir ve profil gelince yeniden gönderir; 503'te `Retry-After` beklemeye tabandır).
**Bilerek kalanlar (gerekçeli):** Türkiye'nin cihaz alanları (`bankPos`, `okc`) küsurat denetiminde değil (Kenya'da gelmez,
kasa kesirsiz birimde tam sayıya zorlar); kasa her Kenya gününde "panelde eşleşmeyen N ürün … Bağla" der (P7 yanıtı
bağlanmayan adları listeler ve testle sabit; metin kasanın işi, o şubede Bağla yok); Nairobi'nin
Kasa raporu alıcıları boşsa gün sonu e-postası "bütün şubeler" alıcılarına (KES ile) gider: birleştirmeden önce
`switchDay` ile birlikte Nairobi'nin alıcıları kurulmalı; fotoğraf okuma istemi Türk lirası varsayar (`photo-read/read.ts`; Kenya'da fotoğraf
istenmez); haftalık özetin kasa geçmişi (`digest.ts`), ana sayfa görevleri, kıyas kartı ve
yönetici raporu Türk lirası; zam bildirimi; sesli okunuşta yalnız "Kenya şilini"; iki fark sözcüğü yardımcısının
birleştirilmesi; kasa farkı toleransı 1 ana birim (sözleşme §9 "1 TL" SHA'lı, iki depo birlikte değişmeli); kart komisyonu,
KP-50, ay sonu tahmini, kâr hedefi, başabaş; ÖKC'siz şubede yazarkasadan geçmeyen satışın anlamı (eTIMS, K4); perakende kataloğuna bağlama
(KP-20, KP-20b); iadeler bölümünün tutarları küsurat denetimine girmez; gün ayrıntısının KDV bölümü yabancı şubede de
"Yazarkasa ve KDV" başlığıyla (ÖKC'siz şubede adı, eTIMS ile birlikte); ham sunucu verisinde kullanıcıya ulaşmayan iki Türk
lirası metni (motorun personel hücresi notu, Bugün'ün kasadan faturalı alım özeti) taramanın gerekçeli izin listesinde. Satış kaynağı satırı (Genel bakış) yabancı şubede
yine yok. **Bunlardan sonradan yapılanlar:** fotoğraf okuma istemi, sesli okunuş, iki fark sözcüğü yardımcısı ve elle
"AsilPOS'tan doldur"un mobil parası (PN-K, 0.94.7); haftalık özetin kasa geçmişi (PN09, 0.95.2); kart komisyonu (PN06, 0.94.6); KP-50 (PN11,
0.96.0); perakende kataloğuna bağlama (KP-20b, PN07, 0.95.0); asistanın "Tümü"deki AsilPOS kartı (0.105.16); Ayarlar kartının küsurat metni (0.110.1).
**Kalanlar:** ay sonu tahmini, kâr hedefi ve başabaş koşulda (K-12b); kasa farkı toleransı
sahipte; ÖKC'siz şubede satışın anlamı ve KDV bölümünün adı eTIMS ile birlikte (S-01: sonra). Testler: `tests/asilpos-gun-sonu-yabanci.test.ts` (10), `tests/asilpos-gun-para-birimi.test.ts` ve
`-vergi-kodu.test.ts` (kapı, küsurat yolu), `tests/asilpos-gun-para-birimi-db.test.ts` (503/409/400/200),
`tests/para-sizinti-gun-db.test.ts` (kabul, e-posta, ekranlar, çıktılar, Ayarlar kartı, Türkiye aynılığı). Ayrıntı
docs/PARA-BICIMI.md › Kasanın günü, docs/ASILPOS.md › Para birimi.

**Kasa (15 Ara):** mağaza kasası okanberk-dev/lafpos#354 birleşti (0.58.0, profil seviyesi 11); eski taslaklar #324 … #332
kapatıldı (dalları duruyor); kasanın kalanlar notu okanberk-dev/lafpos#358 (yalnız belge) sahibin izniyle 15 Ara 10:13'te birleşti. Kenya kasasında ürün adının
Türkçe kuralla büyük harfe çevrilmesi ("Pillow" → "PİLLOW") okanberk-dev/lafpos#359 ile düzeltildi (0.58.1; büyük harf şube
profilinin ülkesinden, Türkiye kasaları bayt bayt aynı). AsilPOS Uzaktan'ın boy uyarısındaki ad KP-11'e
kaldı (kasanın `docs/KALANLAR.md`'si). Bu Mac'te `~/Downloads/lafmaliyet-ekler/` yok: panel birleştirmesi `gh pr merge N --merge
--match-head-commit <SHA>`, ardından `vercel inspect <yayın> --wait` ve `/api/health` ile yapıldı.

**Bulut kabı notları:** kabın Postgres'i ICU sıralamalı açılıyor; `tests/helpers/para-altin-db.ts:101` aynı sıralama tuzağını
taşıyor (CI'ın Postgres'inde sorun yok); `tests/stok-kasa-sabit-db.test.ts` kapta aynı nedenle düşebilir (CI'da geçer). Sığ
klonda `tests/belgeler.test.ts`'in KALAN-ISLER iki testi düşebilir (CI'da geçer). Turbopack derlemesi sembolik bağlı
`node_modules` ile çalışmaz; `cp -al` kopyasıyla derlenir. Paraşüt'ün iki hesaplı testi (`parasut-hesap-db`) CI'da ara ara
düşüyordu (süre tam 15 sn sınırında, saatin bir milisaniyelik tıkı ilk hesabı da erteliyordu): okanberk-dev/lafmaliyet#490
ilk hesabı her zaman dener, testi saati ilerleterek sabitler (canlıda davranış aynı, sürüm yok).

**Bu bölümden açık kalanlar:** P12'nin "Canlıda dikkat"i geçerli; Türkiye mağazasının ÖKC'sinde KDV departmanları ve kamerayla okutmanın cihazda
denenmesi dış bilgi bekler (cihaz); Vergi'nin 2027 kural dosyası Ocak'ta (§6).

## 1. Durum (10 Aralık 2026, sabah)

Bu bölüm Aralık'ın ilk yarısının kaydıdır, güncel durum değildir ("BURADAN DEVAM"a bakılır). Aşağıda dalıyla anlatılan panel işlerinin
hepsi ana daldadır.

**9–10 Aralık gece (sahibin açık izniyle: "taslakta main'e atılması gereken varsa gönderebilirsin", "her şeyi yap"):**
- **Kasa:** 10 PR main'e girdi, squash, tarayıcıdan: #310 (0.43.0, başka POS'tan çekilen kart), #309 (Kenya planı, belge),
  #312 (0.44.0, TR | EN dil), #311, #313, #314, #315 (0.45.0), #316, #317 (0.45.1), #318 (0.46.0). Main ve güncelleme
  kanalı **0.46.0** (profil seviyesi 6). Sürüm satırı çakışmaları dalda çözüldü (CHANGELOG'da bölümler ayrı); zincir
  #311→#318 squash sonrası her adımda `git merge -s ours main` ile güncellendi: her adımda main ağacı = önceki dalın
  ağacı ve yeni birleşme ağacı = CI'ın yeşil verdiği ağaç (karma ile doğrulandı); son ağaç (c3cdab9) yerelde de tam
  `npm test`'ten geçti (572 dosya, 7.050 test). vergi-oranlari'nın "windows" işi bir kez "kasa penceresi önceki sürümle
  açılmadı: 180 sn" ile düştü, yeniden koşunca geçti (zamanlama oynaklığı). **Tuzla 0.46.0'ı 10 Ara 01:03'te kurdu**;
  Marina çevrimdışı (9 Ara 21:4x'ten beri), açılınca alır. Sabah ilk açılışta ikisinin de 0.46.0 ile çevrimiçi olduğu
  Uzaktan › Merkez'den okunur.
- **Panel:** #437 (0.66.0, göç 0127) 23:36'da birleşti ama **Vercel derlemesi düştü**: göç `branches` tablosunun kilidini
  4 denemede de alamadı (iki postgres.js işlemi 5+ dk açıktı; 55P03). Koruma işlemi geri aldı, şema ve yayındaki sürüm
  değişmedi, canlı 0.65.0'da sorunsuz. **Ders: gece yasağı (22:00–03:00) bu yüzden var; izin olsa da göçlü PR gece
  birleşmez.** Göç provası yerel Postgres 16'da yapıldı (0000–0127; var olan şubeler TR/TRY/kafe/tr/kendi, CHECK'ler
  çalışıyor). **10 Ara sabahı (08:4x–09:1x) #438, #439, #440, #441, #442, #443 ve #444 sırayla birleşti** (merge commit,
  tarayıcıdan); her birinden sonra Vercel yayını "Ready". İlk yayın (#438) 0127'yi 2 sn'de uyguladı ("Veritabanı şeması
  güncel (128 migration)"). Panel main **0.68.2**. #444: Sabit giderler'de kira stopajı kira satırının altında yazar,
  kart ve liste toplamı başlıkla aynı (Tuzla 325.669 ₺; kira kartı 180.000 ₺), canlıda doğrulandı. 03:10'daki plan
  Chrome bağlantısı koptuğu için sabaha kaldı (API'den birleştirme commit iletisine iz ekleyebileceği için yapılmadı).
- **Veri düzeltmesi (Faturalar, Tuzla):** sınıflanmamış ("Diğer") faturalar Gelir-gider'de "Sarf malzemesi"ne düşüyordu.
  Enerjisa'nın 16.332 ₺'lik elektrik faturası hem sabit gider "Elektrik" hem Sarf olarak iki kez sayılıyordu → "Hizmet"
  yapıldı (sabit elektrik kalır). Bitki çayları (MİM Çay, Deniz Aydoğan, Hasan Kesgin, İsmail Tarık Sırma, Atlas ıhlamur,
  İlmi Şifa) → Hammadde & İçecek; DSM kargo ücretleri ve MÜ-YAP damga vergisi → Hizmet; çay bardağı, soba demiri, tezgâh
  standı → Kuruluş & Demirbaş. Kontrol bekleyen fatura kalmadı. Aralık net (Gelir-gider): −48.945 → −29.986 ₺; ay sonu
  tahmini ≈ −25.500 → ≈ −6.600 ₺; "Aynı gider iki kez" uyarısı kalktı. Not: bu sırada 8 fatura önce tahmini kategorisiyle
  yanlışlıkla onaylandı, hepsi hemen doğru kategoriye çekildi (VIA PERAKENDE "Kira & AVM" olarak onaylı kaldı).
- **PR açıklamaları:** bu bulut ortamının GitHub API'si her PR gövdesine "Generated by Claude Code" ekliyor (iz denetimi
  düşer). Sahibin kararı (9 Ara): imza "Generated by [NextGen Craft](https://nextgencraft.com)". Gövde tarayıcıdan
  (GitHub sayfası) düzenlenir; birleştirme de tarayıcıdan yapılır (commit iletisine iz girmesin). Bu karar 27 Aralık'ta kalktı: denetim
  PR açıklamasına bakmaz.


**Sürümler:** panel main **0.65.0** (göç 0126); kasa main ve güncelleme kanalı **0.42.0** (#304 0.38.0, #305 0.39.0, #306 0.40.0, #307 0.41.0, #308 0.42.0; 7–8 Ara gece; kasalar gün kapalıyken kurar, "Şimdi güncelle" sahip isterse Uzaktan'dan); site **0.8.1**;
lafmobil #52. Ayrıntı `SURUM-NOTLARI.md` ve git geçmişinde; saatli kayıt DURUM.md'de.

**6 Aralık birleşenler (hepsi incelenmiş başta, CI yeşil, yayın yoklandı):** panel #407 (stok mührünün veritabanı düzeyinde
ikinci güvencesi, 0.55.5, göç 0123), #406 (ölü yollar L9-b, 0.55.6), #408 (vergi ve bordro ayarları Ayarlar › Personel
bordrosu'nda, 0.56.0), #409 (asistana fiş ya da fatura fotoğrafı, yalnız yönetici, 0.57.0), #410 (siteye bağlamada fiyat
hataları, 0.57.1), #411 (Paraşüt'te kapalı aydaki fatura değişikliği kilitlenir ve onaya düşer, 0.57.2; soru 12), #412
(Uzaktan'dan Tuzla fiyatı değişince Marina o günkü fiyatında sabitlenir, "birlikte" yalnız sahip, 0.58.0), #413 (belge), #414
(Paraşüt kapalı ay notları kısalır, işlem geçmişi sığar, sahibin notu korunur, 0.58.1), #415 (bağlamada şube fiyatı küçükleri
N1–N4, iki boyun adı değişince L'nin şube fiyatı yeni kaleme yazılır, 0.58.2). Kasa #298 (0.34.0): AsilPOS Uzaktan'da menüden
fiyat düzenleme (ürüne dokununca fiyat penceresi, yalnız kasadaki ürünler de; Tuzla için "Yalnız Tuzla" ya da "Marina'da da")
ve hızlı komut yolu (Uzaktan açıkken komut ~10–25 sn'de kasada). İki kasa 0.34.0'da (Tuzla 6 Ara 09:47'de kurdu; Marina da 6 Ara).

**6–7 Aralık gece birleşenler (hepsi incelenmiş başta, CI yeşil, yayın yoklandı):** panel #416 (belge), #417 (bağ çözülünce
sitenin ileri tarihli şube fiyatları panelde kalır, günü gelince uygulanır, Fiyatlar'dan iptal edilebilir, 0.58.3), #418
(Paraşüt'te yalnız e-faturadan açılmış kaydın e-fatura değişikliği kapalı ayda kilitlenir, onaya düşer, 0.58.4), #419
(tevkifatlı e-faturada boş KDV doldurma kapalı ayda kilitlenir, 0.58.5), #420 (kasada şirket kartıyla ödenen harcama Aylık
harcamalar'a "Kart ödemesi" ile yazılır, 0.59.0, göç 0124), #421 (Uzaktan dalga 2'nin panel tarafı: Tuzla'nın zamanlı fiyatı ve
bekleyen fiyatın iptali, 0.60.0). Kasa #299 (0.34.1, yerel ikiz listesi Uzaktan'a kesilmeden gider), #300 (0.35.0, harcamada
"Şirket kartı" ödeme türü; kasadan nakit düşmez, gün sonunda ayrı toplam), #301 (0.36.0, Uzaktan dalga 2: Tuzla'nın zamanlı
fiyatı ve iptali, şubeler yan yana, ürün görseli, toplu % değişikliği; seri sınırı yalnız gerçekten değişen yazımı sayar).

**Gece ve sabah temizlikleri (sahibin yetkisiyle):** yerel Postgres'te 38 deneme veritabanı silindi (`lm_yedek_prova`,
`lm_a1_canli`, `lm_p1_prova`, `lm_p1_prova_yedek` korunur); panelde main'e girmiş 307 uzak dal silindi (421 → 144); sitede 2
yanlış sır alarmı kapatıldı; Vercel Production'a `CSP_ENFORCE=1` girdi (uygulanan güvenlik politikası, ihlal yok, 6 Ara 04:0x
doğrulandı). **Sahip kararı:** üç depo (`lafmaliyet`, `lafpos`, `laffogato`) şimdilik açık kalır (gizlenince Actions dakikaları
paralı olur).

**7 Aralık gündüz birleşenler (CI yeşil, yayın yoklandı):** panel #422 (belge), #425 (şirket kartı kalanları: kategorisiz
kart harcaması "yazılamadı" diye görünür, aynı gün/tutar/kategoride elle kayıt varsa "Çift olabilir", pasif kategori
işaretlenir, gün görünümü ve gün sonu e-postasında ayrı "Şirket kartı" bölümü, Tuzla ve Marina testi; 0.60.1, göç 0125),
#423 (Paraşüt başı silinmiş bağlanış notu erken "yazıldı" demez; bağ kalkınca M'nin fiyatı sitenin yuva sütunundan; 0.60.2),
#424 (ürün görseli: siteden çekilen fotoğraf adresi panel ürününe yazılır ve menüyü panelden alan kasaya gider, ürün kartında
"Kasadaki görsel" ile laffogato.net adresi verilir/kaldırılır, elle konanı site ezmez; 0.61.0, göç 0126; bağımsız inceleme).
Kasa #303 (yalnız test: tarihe bağlı iki rapor testi sabit saatle), #302 (panelden gelen ürünün görseli kasada, 0.37.0;
bağımsız inceleme).

**7 Aralık akşam birleşen:** panel #427 (`tasarim-kiti`, 0.62.0, 21:43'te merge commit e6d61cfd; bağımsız inceleme
engel bulmadı, önerdiği düzeltme aynı PR'a girdi: sihirbazda sondan bir önceki adımda "İleri"ye çift dokunuşun ikincisi
yeniden dizilen altbilgide bitirmeye düşüp Kullanıcı ekle'de parola adımını görmeden kullanıcı açıyordu; adım değişiminden
sonra 400 ms içinde gelen bitirme yok sayılır, basılı Enter tekrarı göndermez, `tests/sihirbaz-cift-dokunus.test.ts`).
İçeriği aşağıda "#427" paragrafında.

**Kasalar (Uzaktan › Merkez, 8 Ara 10:2x):**

| Kasa | Sürüm | Not |
| --- | --- | --- |
| Tuzla Köşk | **0.39.0** (8 Ara 01:05'te kurdu) | Gün açık, çevrimiçi; 0.42.0 istendi, gün sonunda kurulur. Tuzla'ya ikiz işlemi yapılmaz |
| Tuzla Viaport Marina | **0.42.0** (8 Ara 10:11'de kurdu) | Gün açık, çevrimiçi. **İKİZ:** 7 Ara 21:42'de 27 satır uygulandı ✓. 8 Ara sabah Uzaktan'dan düzeltildi: Bardak grubu (Yenilebilir bardak +80 ₺) 38 siteli kopyaya, Latte çeşidi 2 siteli kopyaya bağlandı; 18 ürünün siteli/panelli kopyasının fiş yeri Mutfak yapıldı (yerel kopyayla aynı); 11 elle eşlenen yerel kopya siteli adla adlandırıldı. Kuru çalıştırma 10:21: 70 notsuz satır; **"Onay ver (70 satır)" 10:2x'te verildi**, kasa gün kapanınca uygular (yedekli, "Geri al" çalışır). Dışarıda: L'AF CHOCOLATE (sahibin kaldırdığı), Burger Yiyelim MEDIUM TEA (temizlenecek), LOTUS MAGNOLYA (fiyat: kasada 290 ₺, siteli 330 ₺) |

**7–8 Ara gece birleşenler (CI yeşil):** panel #428 (0.63.0, 22:07, ana ekrandan uygulama gibi açılış; ayrıntı
docs/TASARIM.md §6; gerçek iPhone'da denenmesi gereken: açılış ekranı, çekip yenileme, esnemenin kalkması) ve panel #431
(0.64.0, 8 Ara 01:12, sahibin 7 Ara gece "admin panelde gönder" izniyle): grafiklerde noktalı ızgara, yumuşak dolgu,
yuvarlak çubuk, ortak ipucu, göstergenin izi; Genel bakış'ın "Net satış" kartında nokta matrisi; Hesabım'da koyu AsilPOS
profil kartı (nokta matrisinde "A", baş harf avatarı, rol, ad Space Grotesk); kenar çubuğu ve profil menüsünde aynı avatar
(`src/components/brand.tsx`), sıvı metal avatar ve `@paper-design/shaders-react` kaldırıldı. Yalnız görünüm; K19 (personelin
ağacı, menüsü, paleti, ekranları) değişmedi. Vercel'de yoklandı (CSS'te `font-asil`, `asil-dots`). Kasa #304 (0.38.0):
Yönetim › Müşteri ekranı'ndan en çok 5 görsel, boştayken tam ekran döner, sağ altta "Asil Pos" filigranı. Kasa #305 (0.39.0,
sahibin "Tuzla gibi ikisi bir olsun", "Hep açık kalsın" seçimi): müşteri ekranı kasa penceresi kapalıyken de açık (bekçi 11);
yenilenmeyen adisyon görüntüsü 90 sn'de karşılamaya döner. **Donanım notu:** ikinci monitör kapatılır ya da çıkarılırsa
Windows müşteri penceresini ana ekrana taşıyabilir. Duvar kâğıdının hâlâ eski simgeyi göstermesi küçük iş (artık nadiren
görünür; `kasa-bilgisayari.ps1` `New-AsilPosGorseli`).

**Panel #433 (birleşti, 8 Ara 09:57, 0.65.0):** sahibin 8 Ara "açıklamaları kısalt, gereksiz özelliği kaldır, ModPOS'la ilgili
ne varsa kaldır; AsilPOS'a geçtik" ve "ay işleri sade ve aşağıda, kâr/zarar estetik ve tıklayınca pencere, ikon
kütüphanesi" istekleri. Yönetici ekranlarının açıklamaları kısaldı, eski kasa yönergeleri kalktı (`hasModpos` gizlemesi ve
geçmiş veri duruyor). Genel bakış: ayın işleri kartı sade (konu ikonu, tek satır, yalnız sıradaki iş öne çıkar) ve
rakamların ve uyarıların altında; ay sonu tahmini özet (koyu kâr/zarar paneli, aralık şeridi, üç kutu; panele dokununca
bloklar pencerede; zarar uyarısı kartta kalır), docs/AY-SONU-TAHMINI.md. İkonlar: `@phosphor-icons/react` (MIT; çift ton
yalnız bu iki kartta, `src/components/icons.ts` tek giriş; panelin geri kalanı lucide). Sahibin ikinci isteğiyle aynı PR'da yöneticide
masaüstünde ⌘K araması ve profil menüsü kenar çubuğundan içeriğin sağ üstüne taşındı (`top-actions.tsx`, `profile-menu.tsx`;
telefonda ve personelde yerleri aynı, K19). Bağımsız gözden geçirme yapıldı.
**Kalanlar:** personelin gördüğü eski kasa metinleri K19 yüzünden durdu (kasa/fiyatlar yedek metni, kasa formunun Z
metinleri, Bugün'deki cümle, fiyat hatırlatması, personel zili); sunucu metinleri `server/asilpos/admin.ts` "yok (eski kasa
geçerli)" ve `lib/asilpos/status.ts`. Sahibe sorulacak kaldırılabilecekler §5 soru 10.

**Kenya perakende (Madame Coco), 8 Ara akşamı:** plan kasa deposunda `docs/09-KENYA-PERAKENDE.md` (okanberk-dev/lafpos#309).
Panelde dal `sube-tipi-sihirbazi` (şube tipi, şube profili, Yeni şube sihirbazı; sürüm 0.66.0; göç 0127; okanberk-dev/lafmaliyet#437)
10 Ara'da ana dala girdi. Kasada okanberk-dev/lafpos#310 (kart başka POS'tan) 0.43.0'da. Panelde iş türüne göre ekranlar ve örtük Tuzla bağı
(KP-10, 0.67.0) ile para birimine göre gösterim (KP-9; P3–P12, 0.67.2–0.93.0) bitti. **Para birimi kapısı (9 Ara; 15 Ara'da P9 ile Kenya
şilinine açıldı,
0.89.0):** yeni şube yalnız `src/lib/sube-tipi.ts` `SUBE_ACILABILIR_PARA_BIRIMLERI`'ndeki para birimlerinde açılır (kod sabiti, ayar değil).
Neden: panel iki para birimini ayıramazken etkin bir KES şubesi yalnız var olarak Tuzla ve Marina'nın çıktısını değiştirirdi ("Tümü"
toplamı, `notify-recipients.ts` `digestGroups`'ta firma grubu, zil ve asistanın şube listeleri). Kural docs/SUBE.md › Yeni şube: sihirbaz.

**KP-45 mağaza stok belgesi sözleşmesi (11 Ara; dal `stok-belgesi`, yalnız belge, sürüm artmaz):** [docs/MAGAZA-STOK-SOZLESME.md](docs/MAGAZA-STOK-SOZLESME.md)
(geliştirici belgesi, asistanın bilgisine girmez; `knowledge-data.ts` değişmedi), `docs/ASILPOS.md`'de tek cümlelik
bağlantı. Kasadaki eşi AsilPOS deposunda `docs/03-ENTEGRASYON.md` §4l (dal `stok-belgesi`); iki belgenin ortak bölümü
birebir aynı. Defter kasada; sayım, mal kabul ve çıkış panelde belge; kasa bağlantı sorusundaki `stok` işaretiyle çeker,
sonucu, durumu, uygulandığını ve stok özetini imzalı uçlarla yollar. Tuzla ve Marina'nın bağlantı yanıtı değişmez.
KP-46a (model ve eylemler) ve KP-46b (kasa uçları ve altın test) yazıldı (aşağıda).

**KP-8 panel payı (P2, 9 Ara):** dal `kp8-gun-para-birimi` (`para-altin-testleri`'nin ucundan, sürüm 0.67.1; göç yok). Gün
yükünde isteğe bağlı `currency` (yoksa TRY; biçim bozuksa 400), `PAYMENT_KINDS`'e `mobil`; kabul kapısı
`GUN_KABUL_PARA_BIRIMLERI = ["TRY"]` (`src/lib/asilpos/day.ts`, kod sabiti; KES'i P12 ekledi, 0.93.0). Şubenin para birimi
kapıda değilse ya da kod tanınmıyorsa 503 `currency_not_ready` + `Retry-After: 3600` (kasa 503'ü üstel beklemeyle kendiliğinden
yeniden dener, 400/409'u 365 gün park eder: bu yüzden 503), kapı açıkken uyuşmazlık 409 `currency_mismatch`; ikisinde de
hiçbir şey yazılmaz (`src/server/asilpos/ingest.ts`). Para kaydı olan şubenin (kasa, gelir-gider, sabit gider, personel, yatırım,
stok ve şube fiyatı kayıtları) ülkesi ve para birimi değişmez (`src/server/actions/branches.ts` `paraKaydiVar`). Hesap sözleşmesi §1, §5, §6 değişti, yeni SHA `f523070a…`: kasa deposunun
kopyası ve sabiti eş PR'la (K4) aynı gün güncellenmeli (testler yalnız kendi deposunun SHA'sına bakar, iki depoyu
karşılaştıran test yok). Kasanın iki yeni koda davranışı docs/ASILPOS.md › Para birimi'nde.

**KP-6b panel eşi (11 Ara):** dal `hesap-vergi-kodu` (main'den; sürüm artmaz, davranış değişmez; göç yok). Hesap sözleşmesi §6'ya
vergi kodlu şubenin oran ve kod başına KDV dökümü satırı eklendi, yeni SHA `7fb2a01b…` (kasanın `vergi-kodu` dalındaki kopyayla
bayt bayt aynı). Ayrıştırıcı `z.vat[].code`'u reddetmeden düşürür, aynı orandaki iki satırı (Kenya %0 sıfır oranlı ve muaf)
ayrı tutar, gün KDV'si satırların toplamından (`tests/asilpos-gun-vergi-kodu.test.ts`). Gün
ayrıntısında iki %0 satırı vergi koduyla ayrılır (0.94.4); Kenya'nın günü P12'den beri kabul edilir (0.93.0).

**KP-17 c panel payı, önceki gün iadeleri (12 Ara):** dal `gun-iadeleri` (`hesap-vergi-kodu`'nun ucundan, sürüm 0.77.0, göç
0135: `pos_day_reports.iadeler`, yalnız ekleme). Gün yükünün `iadeler` bloğu yumuşak okunur (bozuk ya da Σ'si tutmayan blok
düşer, gün reddedilmez), kendi sütununda saklanır; nakit iade Gün içinde çıkan'a katılır (ön doldurma, otomatik rapor, gün
sonu e-postası; olması gereken kasanın `z.expectedCash`'iyle tutar, Kasadan çıkanlar'a ve Aylık harcamalar'a yazılmaz).
Kasa raporu ekranında "Önceki gün iadeleri" kartı, metinde kasanınkiyle bayt bayt aynı blok, Satışlar'ın bandında ayrı satır
ve net ciro; Gelir-gider'in cirosu da düşer (PN05, 0.94.5). Hesap sözleşmesi kasanın `gunler-arasi-iade` dalındaki
kopyayla aynı (SHA `6c89637b…`). Kafenin çıktısı iade işinden önceki koddan sabitlendi (`tests/iade-kafe-sabit*.test.ts`).
Göç ve sürüm 14 Aralık'ta mağaza zincirinin (göç 0129–0134, sürüm 0.75.0) ve KP-48c'nin (0.76.0) ardına alındı: göç 0135
(aynı SQL, snapshot zincirin 0134'ünün üstüne yeniden üretildi), sürüm 0.77.0.
İnceleme düzeltmeleri (12 Ara): asistanın `gun_sonu`'su nakit iadeyi ve iade özetini verir; muhasebe paketinde iade ayrı
sekmede; Kasadan çıkanlar boşken formun Gün içinde çıkan'ı AsilPOS'un
ön doldurmasına kalır; okunamayan blok saklı işaretle otomatik raporun notunda, gün sonu e-postasında ve işlem geçmişinde
söylenir; kesik belge listesi kuralı gevşedi (liste sayıdan kısaysa Σ ≤ toplam); iade bloğu tarayıcıya gitmez. **Kasa tarafına
açık:** `iadeler.docs` için bayt bütçesi (yaklaşık 1.200 belgeden sonra gövde 256 KB'ı aşar ve gün 413 alır; belgeler sondan
kısalsın, `count` kalsın; panel kısa listeyi kabul eder).

**Sade Vergi ve şirket tipi (14 Ara):** dal `vergi-sade` (taban `gun-iadeleri`, #460; okanberk-dev/lafmaliyet#468, 14 Ara'da birleşti;
göç yok; sürüm 0.78.0). Sahibin 13 Ara isteği ("şirket tipi ekleme yap ve o da geri gelsin … doğru bilgilerle ve basit
bir şekilde"): 27 Kasım'da kaldırılan Vergi bölümü **tek ekran** olarak döndü, eski modül dönmedi. **Vergi**
(`/panel/vergi`): sekmesiz, yalnız yönetici, Kâr & ödemeler'in son satırı; palette "Vergi", "KDV tahmini" (`#kdv`),
"Geçici vergi" (`#gecici`). Beş kart: geçen ayın KDV'si (devreden zincirli; tevkifat
ve yurt dışı hizmetin KDV'si KDV-2'de ayrı, yurt dışı hizmetinki aynı ay indirilir), yılın kâr vergisi
(bugüne kadarki kâr ana rakam, altında "bu hızla yıl sonunda"), geçici vergi (son biten çeyrek), maaş vergileri ve SGK,
önümüzdeki 60 günün vergi takvimi ("Ödemeler'e ekle" şablonla açılır, tutarı yönetici yazar). Her kart "Tahmin; kesin
rakam muhasebecinizde." der; firma geneli (Türk lirası şubeleri birlikte), para ekranı: yabancı şubede kapalı, verisi
girmez. **Şirket tipi** Ayarlar › Şirket tipi'nde (`#sirket`; şahıs, limited, anonim; kurumda "ilk kez kuruldu" ve kuruluş
yılı); seçilmemişse aynı seçim Vergi ekranının başında, kâr ve geçici vergi kartı rakam göstermez. Eski alt adresler
(`/panel/vergi/gelir-gider`, `/demirbas`, `/kurallar`) Vergi'ye yönlenir; eski `?kaldirildi=vergi` bağlantısı notsuz açılır.
Asistan vergi rakamı üretmez, ekrana yönlendirir; Yardım ve asistanın bilgi tabanı güncellendi. 2026 değerleri ve
kaynakları docs/VERGI.md'de; **kaynak bekliyor:** şahsın geçici vergi oranı %15 (muhtemel, ekranda notla), SGK prim ödeme
günü (doğrulanamadı, ekranda yazılmaz). Kafenin (Tuzla, Marina) ekranları ve rakamları değişmedi. Testler
`tests/vergi-sade.test.ts`, `tests/vergi-sade-db.test.ts`, `tests/vergi-kaldirildi.test.ts`; tarayıcı denemesi
`scripts/vergi-e2e.ts` (320, 768, 1280 px; seçilmemiş, şahıs, limited; müdür açamaz; taşma ve 44 px; takvimden şablonla
ekleme; kart satırlarının `dl` yapısı) 56 denetim geçti. **İnceleme düzeltmeleri:** yurt dışı reklam ve hizmet giderinin KDV'si
KDV-2'ye ve aynı ayın indirimine girer (oran: kalemin KDV oranı, yoksa bölümün varsayılanı; haritada ayrı oran yok); takvimin
her satırı kendi şablonuyla açılır (KDV-2 ve gelir vergisi taksitleri yalnız bağlantıyla açılan şablonlar, Ödemeler'in şablon
seçiminde kart yok); doğrulanmamış oran, tip seçilmeden önceki metinde de "doğrulanmadı" çekincesiyle yazılır.
**Açık:** yurt dışı internet reklamının stopajı maaş kartının muhtasarına girmiyor (eski modül sayıyordu; kural ve oran
haritada doğrulanmadı, sahibe sorulacak). KDV-2 takvim satırı yalnız tevkifatlı alışı ya da yurt dışı hizmeti olan ayda
çıkar (DP2, 0.101.1).
**Sahibe sorular (varsayımla ilerlendi; yanıtlar yalnız ayar, sabit ve metin değiştirir; docs/VERGI.md):** (1) şirket
hangi tipte; şahıs ise tek sahip mi, ortaklık mı; limited ya da anonimse ilk kez mi kuruldu (varsayım: panel tipi uydurmaz,
yönetici seçer; şahıs tek sahip sayılır, ortaklık ekranda bir cümleyle söylenir); (2) tahmin hangi ciroya dayansın:
Gelir-gider'in kasa cirosu mu, yazarkasa Z'si ya da AsilPOS'un KDV dökümü mü (varsayım: Gelir-gider, farkı kartın notu
söyler); (3) karaoke box ve ortak adına alınan faturalar aynı vergi numarasında mı, tahmine girsin mi (varsayım: girmez);
(4) Ödemeler'deki vergi hatırlatıcılarına panel tutar yazsın mı (varsayım: yazmaz, yalnız gösterir); (5) kâr vergisi
"bugüne kadarki kârla" mı "bu hızla yıl sonuna" mı (varsayım: ikisi, ana rakam bugüne kadarki). **Ocak'ta:** 2027 tarifesi
ve oranları açıklanınca yeni yılın kural dosyası (bordronun L10 emsali); o güne dek ekran son yılın değerleriyle hesaplar ve
uyarır.

**Para birimine hazır olmayan ekranlar (P3, 9 Ara):** dal `para-hazir-ekranlar` (`kp8-gun-para-birimi`'nin ucundan, sürüm
0.67.2; göç yok). Her panel ekranı tek kayıtta üç sınıftan birinde (`src/lib/ekran-para.ts` `EKRAN_PARA_SINIFI`): parasız
(17 ekran, her şubede açık), para (42 ekran, para birimi Türk lirası olmayan şubede kapalı), hazır (o gün boştu; P8, P10a,
P10b doldurdu). Faturalar, Tedarikçiler, cari ve Ödemeler sınıftan bağımsız yabancı şubede kapalı (işletme geneli kayıt
Türk lirası). KP-10'un düzeninin üstünde: menü, palet ve kayıt araması, alt menü, sekmeler, sayfa kapısı (`EkranKapisi`,
`tipKapisi`), tutar yazan eylemler (`paraAcikOlmali`), Şube ayarları'nda deneme e-postası. Tuzla, Marina ve "Tümü"de değişiklik
yok (KP-10 altını, para altın testleri). Testler `tests/ekran-para.test.ts` (sınıfsız sayfa, parasız ekranın simge düzeyinde
içe aktarma ağacı taraması) ve `tests/ekran-para-db.test.ts`. Kapsam dışı bırakılan zil ve asistan (P8), MCP ve dışa aktarım
(P6), "Tümü"nün yabancı şubeyi toplaması (P4) ve Karaoke'nin seans eylemleri (PN16, 0.96.2) sonra yapıldı; firma geneli yazımlar (ürün, fiyat tabanı,
Ayarlar) para kapısı olmadan (yalnız ekranları kapalı); docs/SUBE.md › Şube tipine göre ekranlar: para birimi. İnceleme
düzeltmeleri (2. tur): kapı kaydın şubesine de bakar (mal girişi, transferin iki ucu ve iptali, stok defteri, sayımın ek
kalemleri, Maaşlar; Tuzla ya da "Tümü" seçiliyken de); yabancı para birimli şube faturanın şubesi olamaz (seçicide yok,
tedarikçi kartı ve toplu atama reddeder, eski kart varsayılanı ve Paraşüt hesabının şubesi yok sayılır); tedarikçi kartı ve
geçmişi, harcamanın ve faturanın geri alınması kapıdan geçer; tarama "(TL)" ve biçimleyicinin ad alanını da bulur; Tahmini
stok'un sekmeleri ve Onaylar'ın "Reçete defteri" düğmesi kapalı ekrana götürmez. Zilin "Ödendi"si
(`markReminderDone`) ve geri alması (`restoreReminder`) 0.96.2'de (PN16), sayfa yüklenirken sekmelerin tipsiz çizilmesi 0.110.1'de kapandı.

**"Tümü" yalnız ana para birimini toplar (P4, 9 Ara):** dal `tumu-ana-para` (`para-hazir-ekranlar`'ın ucundan, sürüm 0.68.0;
göç yok; okanberk-dev/lafmaliyet#442, 10 Ara'da birleşti). Para tabloları yeni `paraBranchWhere` / `paraBranchWhereWithShared` /
`currentParaBranchWhere`'den
okur (`src/server/branch-scope.ts`): "Tümü"de şubesiz kayıtlar ve Türk lirası şubeleri (pasif dahil), yabancı para birimli
şube hariç; yabancı şube seçiliyken işletme geneli yok, firma kipi yok (`areaScope`, `viewScope`, `sharedShownFor`,
`companyWideScreens`, çip). `branchWhere` değişmedi: denetim kaydı, bildirim günlüğü, personel listesi, vardiya ve özel
günler "Tümü"de Kenya'yı gösterir. Şube listesi üstünden toplayanlar `toplamaSubeleri()` / `kapsamKasalari()`'ndan
(`src/lib/branches.ts`). Şube seçicide yabancı şube ayrı grupta ("Kenya şilini › Nairobi · KES"); yokken çizim aynı.
Yabancı şube yokken SQL aynı: taban dalla 762 veri sorgusu karşılaştırıldı, fark yalnız şube kütüğü okuması. Kenya
altınlarından P4'ün satırları silindi; ortak yükleyicilerle haftalık özet ve dışa aktarım da düzeldi. Kalan satırları P6
kapattı (aşağıda). Ad eşlemesindeki satır bağlamayı P7 kapattı (aşağıda; işaret kalktı). "Tümü"nün sayım
listesi ana para biriminin; ay sonu sayım bildirimi ve şubeye bağlı alıcının satırı bütün kasalarla (yabancı şube kendi
bildirimini alır, alıcı eşlemesi bozulmaz).
Testler: `tests/para-kapsami.test.ts` (kaynak taraması ve saf kurallar), `tests/para-kapsami-db.test.ts`,
`tests/para-kapsami-yok-db.test.ts`; docs/SUBE.md › Tümü ve para birimi.

**Para biçiminin temeli (P5, 9 Ara):** dal `para-bicimi-temel` (`tumu-ana-para`'nın ucundan, sürüm 0.68.1; göç yok;
okanberk-dev/lafmaliyet#443, 10 Ara'da birleşti). Bu dilimde hiçbir ekran dönüşmedi; araçları sonraki işler (P6, P8, P10) kullanır:
`paraBicimi(birim)`
(`src/lib/format.ts`; TRY'de bugünkü `tl`/`money`/`tl2`/`tlUnit`'in kendisi, KES'te "5.260 KES", birim fiyat kesirli,
tanınmayan birimde "—"), `subeParasi` / `kapsamParasi` (`src/lib/para.ts`), `seciliPara(kapsam?)` (`src/server/para.ts`;
verilen kapsam okumayla aynı daraltmayı görür, müdürün kilidi dahil) ve istemci için sayfanın sağlayıcısı `SayfaParasi`
(`src/components/panel/para-sayfasi.tsx`, kanca `useParaBicimi`): sağlayıcı sayfadadır, kabukta değil (Next gezinmede
düzeni yeniden çizmez; kabuktaki ilk tasarım başka sekmede seçici değişince eski şubede kalıyordu, bağımsız inceleme
gerçek sunucuda gösterdi, düzeltme `next dev`'de iki sekmeyle doğrulandı). Zil ve asistan tutarı kendi eylemlerinde
`seciliPara()` ile üretir. Varsayılan yok (sağlayıcısız, okunamadı ya da kütük okunamadığı için "Tümü"ye düşen seçimde
"—"), değer gelene dek bileşen askıda. İsteğin ve sayfanın şube seçimi kütüğü ve oturumu istekteki çerez kabından okur:
gerçek sunucuda kütük okuması hiçbir sayfada artmadı, hepsinde azaldı; eylemde para biçimi ilk seçimden sonra okuma
eklemez. Hazır ekran kuralı taramada (`hazirEkranBulgulari`: tl ailesi, "₺" / " TL" ve Türk lirasına sabit biçim, ör.
yardımcının `= ANA_PARA_BICIMI` varsayılanı; örnek ağaçla sınanır); ortak yardımcının biçim parametresi zorunlu. Adımlar
docs/PARA-BICIMI.md. Testler `tests/para-bicimi.test.ts`, `tests/para-bicimi-db.test.ts`.

**Ekran dışı çıktılarda para birimi (P6, 9 Ara):** dal `tumu-eposta-asistan-mcp` (`para-bicimi-temel`'in ucundan, sürüm
0.70.3 (ana dal 0.70.1'e çıktığı için 13 Ara'da 0.70.2'ye, konsol çerezi düzeltmesi #466 0.70.2'yi aldığı için 0.70.3'e artırıldı); göç yok; okanberk-dev/lafmaliyet#445). Ekranların P3 kaydının karşılığı `src/lib/cikti-para.ts`: her e-posta, Claude bağlantısının,
panel ve sesli asistanın aracı, işlem kartı, belge döndüren uç ve gönderen dosya `parasiz` / `para` / `hazir`; tek okuma
noktası `yabanciKapsamKapali(çıktı, kapsam, şubeler)` (P8 ve P10 bir çıktıyı açarken kaydını `hazir` yapar). "Tümü" ve
işletme geneli çıktılar `toplamaSubeleri` / `paraBranchWhere` ile; yabancı şubenin kapsamında tutar taşıyan çıktı kapalı
metni verir (MCP ve asistan `{ kapsam, kapali }`, işlem kartı ToolInputError, dışa aktarım ve muhasebe paketi 409 düz
metin). Sabah özetinin alıcı grupları ana para birimindeki kasalarla; yabancı şubeye bağlı alıcı bildirim günlüğüne
"Atlandı" satırıyla yazılır (günde bir, `para-atlandi:<gün>:<adres>`), Hatırlatıcılar'daki satırda not. Kenya altınlarının
iki listesi boş (vardiyanın "Tümü"de Nairobi'yi göstermesi para dışı ve doğru: `parasiz` yoluyla denetlenir); kaynakta
`para-kapsamı: P6` kalmadı. Yabancı şube yokken SQL taban dalla aynı (katalog, 12.529 sorgu küme olarak). Testler
`tests/cikti-para.test.ts`, `tests/para-cikti-db.test.ts`; docs/SUBE.md › Ekran dışı çıktılar, docs/BILDIRIMLER.md ›
Başka para birimli şubenin alıcısı. Bağımsız incelemenin beş bulgusu kapandı: sesli asistanın kapısı adın tutabileceği her
şubeyi sorar ve kendi araçları çözdükleri şubeyi ikinci kez sorar; Günlük işler "adres yok" yerine nedeni yazar; indirme
bağlantıları (`download`) kapalıyken ekranda metin çizer (`KapaliDosya`); sesli asistanın okuyucuları ve fiş kartı taramada
ve para kuralında; stok araçlarının kapısı yalnız yöneticinin görünümünde.

**Ad eşlemesinin şube ayrımı (P7, 11 Ara):** dal `ad-esleme-sube` (okanberk-dev/lafmaliyet#451; `tumu-eposta-asistan-mcp`'nin ucundan, sürüm
0.70.4: #445 0.70.3'e çıktığı için artırıldı; göç yok). Dalın "Sürüm 0.69.2 ve sürüm notu" commit'i taban dal
birleşmeden önceydi, sürüm sonraki birleştirmelerde 0.70.4 oldu (geçmiş yeniden yazılmadı). Değişmez kural: ana para biriminde (TRY) olmayan şubenin satış satırı perakende kataloğu
(KP-20b) gelene dek hiçbir yoldan `products` satırına bağlanmaz. Gün sonu gelişinde kalem, site ve ad adımı yabancı şubede
atlanır (üçü de Türkiye ürününe ve reçetesine götürür; kasanın hizmet işareti korunur, satırın kalem ve menü kimliği yine
saklanır). Türkiye satırından öğrenilen ad hafızası ve site bağı geriye dönük uygulanırken yabancı şubenin satırları hariç
(`rematchPosSalesByName`, `rematchPosSalesBySite`, `applyAsilposMatches`, Kasada var'ın "öbür şube" yayılması). Elle
bağlama doğal Türkçe UserError ile reddedilir (satıra ürün, HİZMET, eşleşmeyi kaldırma, eski ürün, yalnız yabancı şubede
geçen adı eşleme, ürün açarak bağlama, siteden ürün açma, Kasada var'dan panele alma ve yerel ürüne bağlama); ret metni
rakamsız. Okurken çözenler (kasa ikramı, stok defteri) yabancı şubede çözmez: Türkiye reçetesiyle stok düşmez. Kasada var
"Tümü"de `kapsamKasalari` ile. `pos_mappings` işletme geneli kaldı. Kapılar `urunBaglanir` (`src/lib/ad-esleme.ts`) ve
`yabanciSubeler` / `yabanciHaric` / `yabanciSatirReddi` (`src/server/asilpos/ad-esleme.ts`); yabancı şube yokken eklenen
koşul `undefined` (SQL taban dalla aynı; eklenen yalnız şube kütüğü okumaları: bağlayan her işlemde bir, "Panelde ürün aç
(siteden)" üç işlemde üç, Kasada var işlemden önceki kapıda bir daha, gün alımında para birimi bir, kütüksüz ikram okumasında
tek kasada da bir; `tests/ad-esleme-sorgu-db.test.ts` sayar). "Eski ürün" istekteki adı satırın adından farklı olsa da Tuzla
ve Marina'da önceki gibi kabul eder; yalnız yabancı şubede geçen ad Türkiye satırının kimliğiyle reddedilir (`yalnizYabancidaGecen`;
ilk sürümde her ad farkı reddediliyordu, incelemede düzeltildi). Kaynakta `para-kapsamı: P7` kalmadı.
Testler: `tests/ad-esleme-db.test.ts` (bugünkü Tuzla ve Marina davranışı; ayrı commit, taban dalın son ucunda da 12/12
geçti), `tests/ad-esleme-yabanci-db.test.ts` (Nairobi, KES, "Espresso" örneği; 14 sınama, taban dalda 13'ü düşer),
`tests/ad-esleme-sorgu-db.test.ts` (yabancı şube yokken kütük okuma sayıları; toplu öneride satır başına değil; ikram okuması
veri kümesinin kütüğünü kullanır), `tests/ad-esleme.test.ts` (saf kural ve kaynak taraması: ürüne bağ yazan her
dosya ve işlev kapıdan geçer, okurken çözen her dosya `urunBaglanir`'ı sorar). ModPOS'un hafızadan bağlayan içe aktarması
artık yok (ModPOS geçmişi gün toplamı yazar, ürün bağlamaz); yapay zekâ ürün eşleştirmesi fatura kalemi içindir, satış
satırına dokunmaz. docs/SUBE.md › Ad eşlemesi ve yabancı şube, docs/ASILPOS.md › Günlük satış. Bilerek bırakılan: Ayarlar › AsilPOS
kartı "Tümü"de yabancı şubenin eşleşmemiş adlarını yine listeler (bağla düğmesi yalnız o şubede geçen adda reddeder); eski
ürün (`legacy`) işareti artık yabancı şubenin satırında okunmaz (Tuzla ve Marina'da ortak kalır); yabancı satırın saklı `productId`'si okurken sıfırlanmaz (bugün
yazan yol yok); yeni satır yazımındaki kural (`saveLine`) P10a (0.90.0) ile işler: yabancı şubede ad hafızası uygulanmaz.

**KP-10 (9 Ara):** panelde dal `is-turu-ekranlari` (sürüm 0.67.0), `sube-tipi-sihirbazi`'nın (okanberk-dev/lafmaliyet#437)
üstüne kurulu; yazıldı, incelendi, inceleme düzeltmeleri ve kalan küçük açıklar (yabancı kafede yemek kartı yok, "bu şubede
kullanılmıyor" düğmeleri, yabancı şubede banka POS kartı, WhatsApp numarası alanı, komut paletinin kayıt araması) kapandı.
okanberk-dev/lafmaliyet#438 ile 10 Ara'da ana dala girdi. Göç yok. Ülkeye göre bordro sonraki iş (YAPILACAKLAR).

**KP-20 perakende kataloğu (11 Ara):** panelde dal `perakende-katalog` (main'in ucundan; sürüm artmadı, ekran yok; göç 0129
yalnız ekleme; okanberk-dev/lafmaliyet#453, 14 Ara'da #467 ile ana dala girdi). Şubeye bağlı ayrı tablo `perakende_urunler`, saf kurallar
`src/lib/perakende/katalog.ts`,
veri katmanı `src/server/perakende/katalog.ts`, yetenek `katalog.yonet` (yönetici, müdür; alış maliyeti yalnız yönetici);
kataloğu olan şubenin ülkesi, para birimi ve iş türü değişmez. Kafenin ürün listesi, menü ucu, bağlantı yanıtı ve profil
kilidi altın testle sabit (`tests/perakende-katalog-sabit-db.test.ts`; dosyalar taban dalda üretildi). Barkod sağlama
yardımcısı tek kopya oldu (PN15, 0.96.1). İnceleme düzeltmeleri: tarama testi göreli içe aktarmayı da çözer;
profil kilidi ile ilk ürün yazımı şube satırı kilidiyle yarışmaz (kataloğu olan şube perakendeye dönebilir); kodlarda görünmeyen
ve tam genişlikli karakter reddedilir; NUL, sonsuz sayfa ve geçersiz kimlik doğal yanıt alır; tasarım notu asistanın bilgi
tabanında yok; altın teste Kapalı Şube eklendi (dosya taban dalda yenilendi). Açık soru KP-56: müdür mağazanın fiyatını yazıyor
(kafede fiyat yöneticinin). docs/PERAKENDE-KATALOG.md.

**KP-46a mağaza stok belgesi (11 Ara):** panelde dal `stok-belgesi-model`, `perakende-katalog`'un (okanberk-dev/lafmaliyet#453)
üstünde (sürüm artmadı, ekran yok; göç 0130 yalnız ekleme; 14 Ara'da #467 ile ana dala girdi). Üç tablo (belge, okutma olayı, belge satırı),
saf durum makinesi `src/lib/perakende/stok-belgesi.ts`, veri katmanı `src/server/perakende/stok-belgesi.ts`, ince sunucu
eylemleri, yetenekler `stok.say` (yönetici, müdür, personel) ve `stok.onay` (yönetici, müdür). Şubede tek açık sayım; olay
tekrarsız; kör sayım (beklenen ve fark yalnız `stok.onay`'da); bitişten sonra gelen okutma geç gelen olarak yazılır ve belgeyi
yeni sürümle kasaya döndürür, onaydan sonra reddedilir; sürüm şube başına danışma kilidiyle. Stok belgesi olan şubenin ülkesi,
para birimi ve iş türü değişmez. Kafenin menü ağacı ve stok sayımı ekranı altın testle sabit (`tests/stok-belgesi-sabit-db.test.ts`;
dosyalar taban dalda üretildi). Çıkış nedenleri sözleşmenin listesi (`hasar`, `kayip`, `tedarikciye_iade`, `ic_kullanim`,
`diger`; `numune` 0.106.0'da eklendi). docs/MAGAZA-STOK.md. İncelemenin
düzeltmeleri: kasanın "bekliyor" durumu sürüm değişince silinir ve yalnız kasaya giden belgeye yazılır; ilk okutma anı
belgenin açılışından önceye düşmez (sözleşmenin iki kopyasına yazıldı; dosyadan yüklenen açılış sayımı, KP-48c, bu sınıra
bağlı değil: yükleme yolu alt sınırı uygulamamalı); sonradan metreye çevrilen ürün ve 12.000'i aşan geç okutma sayımı kasaya göndermez; ürün başına toplam 1.000.000;
`stok.say`/`stok.onay` satırları ROLLER.md'de ekran gelene dek yorumda (asistanın bilgi tabanı taban daldakiyle aynı).

**KP-46b mağaza stok belgesinin kasa uçları (11 Ara):** panelde dal `stok-kasa-uclari`, `stok-belgesi-model`'in üstünde,
`stok-belgesi` (KP-45 sözleşmesi) birleştirilerek (sürüm artmadı, ekran yok; göç 0131 yalnız ekleme: şubenin stok özeti
tablosu; 14 Ara'da #467 ile ana dala girdi). Altı imzalı uç (`/api/panel/pos/stok/belgeler`, `belge/sonuc`, `belge/durum`, `belge/uygulandi`,
`belge/olaylar`, `ozet`): şube imzanın şubesi, tekrar anahtarı her denetimden önce, tek işlem, işlem geçmişine "AsilPOS";
liste sayfalı (1 MB, `devam`), başka kasanın çektiği belge görünmez, "Kasayı serbest bırak" uygulanmamış belgeleri bırakır.
Bağlantı yanıtına `stok: { isaret, v }` yalnız perakende ve stoğu açık şubede; kafede sorgu yok, yanıt bayt bayt aynı (sorgu
günlüğüyle altın test `tests/stok-kasa-sabit-db.test.ts`, dosyalar taban dalda üretildi). Kafenin "Kasadan mal girişi"
uçları perakende şubeye 409 `perakende_sube`. Kasanın bildirdiği stok seviyesi saklanır; düşükse Bitir, tamamla ve onay
uyarı döndürür (engellemez). Yeni zamanlayıcı ve itme yok. docs/MAGAZA-STOK.md §9.
İncelemenin düzeltmeleri (aynı dal): liste adayları kilitlenir (aynı anda çeken iki kasadan yalnız biri belgeyi alır);
sonuçta sayılmayanlara 12.000 sınırı yok (onay Sıfırla'yı denetler); özet şube başına kilitle (eşzamanlı yeniden deneme tek
kayıt), bakiyelerde yalnız şubenin ürünleri, 10 dakikadan ileri anlı özet 400; durumda eski anahtarın yeniden denemesi
`tekrar`; kasanın kendi anları (özet, uygulandı) 2000–2100, cihazın saatiyle gelenler 1–9999 (saati 1970'te kalmış
telefonun okutması kabul edilir; dışı 400, 500 değil); sayılmayanların kimlikleri tek dizi parametresiyle; kafe şubesinin imzasıyla bildirimler mağaza tablolarını okumadan
`perakende_degil`; hata günlüğü sorgu parametresiz; Bitir, tamamla ve onay belgenin kasaya giden biçimini ölçer (1 MB'a zarf
payıyla sığmazsa eylem geri alınır). Sözleşmenin iki kopyasına (panelde `stok-belgesi`, kasada §4l; aynı metin) yazıldı:
satır sınırı sayfayı tek başına tutmaz, panel kasaya giden biçimi eylemde ölçer; özetin anı panel saatinden 10 dakikadan
çok ileriyse 400 `invalid` (`an`). Bugünkü kasa saat farkını `simdi`'den ölçtüğü için ikincisinden etkilenmez.

**KP-47a barkod okuyucu katmanı (11 Ara):** dal `barkod-okuyucu` (origin/main 49f3fbb'den; 14 Ara'da #467 ile ana dala girdi; göç yok, sürüm
artmadı). Yalnız klavye gibi okuyucu (ZEBRA TC21 DataWedge, USB,
Bluetooth): saf çekirdek `src/lib/barkod/` (algılayıcı: ortalama ≤ 35 ms, en az 6 karakter, Enter / Tab ya da 100 ms
sessizlik; EAN-13/8, UPC-A/E sağlaması, Code 128 / diğer, AIM kimliği; 1500 ms susturma; `okuyucuEtkin`: yalnız perakende ve
barkod/sayım/mal kabul açık şube), React katmanı `src/components/barkod/` (`useBarkodOkuyucu`, `OkutmaKutusu`, sesler
`sounds.ts`'in `okut` / `okut_hata` türleri). Okuyucuyu yalnız mağaza ekranlarının dosyaları içe aktarır (`tests/barkod-kapsam.test.ts` izin
listesi). Gerçek Chromium denemesi `npm run barkod:tarayici` (ilk sürümde 22 adım, masaüstü ve
Android öykünmesi). DataWedge kurulum ve elle deneme listesi docs/BARKOD.md. Kamera (BarcodeDetector, çoklu doldurucu,
CSP'ye WASM izni) KP-47b ile geldi (0.84.0). Plandaki "inter-character delay 20–50 ms" önerisi 35 ms eşiğiyle
çelişiyordu: belge 0 ms (varsayılan), karakter düşerse 10, en çok 20 ms der (dördüncü turdan beri; 50 ms'de kod insan
yazımı gibi kutuya düşer, okutma kutusunda Enter'la elle okutma olur).
İki bağımsız inceleme bulguları düzeltildi (11 Ara): okutma kutusunun klavye tuzağı (Tab ile çıkılır; odak yalnız boşluktan
ve dokunulan düğmeden geri alınır, `src/lib/barkod/odak.ts`), kutuda yarım elle metin varken dize okutması (tek okutma,
metin kalır), dize biçiminde adet gibi başka kutuya gelen EAN/UPC (kanca okutma sayar, Enter formu göndermez; dördüncü
turdan beri sayı kutusunda harfli ve başka uzunlukta kod da, aşağıda), açılır liste ve düzenlenebilir alanda geri dönüş, yutulan
harfin geldiği kutuya geri yazılması, IME bileşimi sürerken okutma, sağlama hanesi 0 testleri, DataWedge kurulumunda AIM
ayarının yeri (Scan params › Code ID type) ve UPC-E0 ayarları, İngilizce hata metinleri. Tarayıcı denemesi 37 adım.
Reddedilen: son eksiz iki okutmanın 100 ms'den yakın gelmesi (Bluetooth takılmasıyla ayrılamaz; Enter son eki açık tutulur,
belgede), `sounds.ts`'in kafe paketine iki desen eklemesi (davranış aynı; panelin bütün sesleri orada,
`tests/ses-cikisi.test.ts`). **TC21'de denenecek:** ekran klavyesi bileşimi
sürerken okutma (yalnız masaüstü Chromium'da denendi).
Doğrulayıcının düzeltmelerde bulduğu üç açık kapandı (11 Ara): (1) okutmadan hemen önce elle basılan tuşu koddan ayırma
kuralı okuyucunun kendi ilk karakterini atıyordu; **ana oturumun kararıyla kural tamamen kaldırıldı** (aşağıda). (2) Dize
biçiminin son eki Enter'ın donanım zamanı metinden önce kalınca tanınmıyordu (form gönderiliyor ya da iki okutma çıkıyordu):
`metinSonekiMi` damgalar arası mutlak farka ya da işlenme anlarının farkına bakar; okutma kutusu da metni arada gelen her
tuşta unutur. (3) Kanca her kutuya tek seferde gelen 8/12/13 haneli sayıyı barkod
sayıyordu (pano önerisiyle telefon, fatura no): tel, email, url, password, tarih/saat türleri, tel/email/url kipleri, tel*,
email, one-time-code, cc-* belirteçleri ve `data-barkod-yok` işaretli kutular hariç (`barkodDisiKutu`); KP-48/49'un fatura
no, belge no ve telefon alanları `data-barkod-yok` taşır (`src/components/magaza/`). Tarayıcı denemesi 48 adım (yeni 11 adımın 10'u eski kodda düşüyor).
Doğrulayıcının tarayıcıdaki "90 ms" örneği gerçekte 105 ms ara üretiyor (CDP gidiş dönüşü) ve diziyi `KOPMA_MS`'de bölüyor:
bilinen kısıt, deneme 75 ms bekler.
Önek ayırma kaldırıldı (11 Ara, ana oturumun kararı): okutmadan 100 ms'den kısa önce insanın bastığı tuşu koddan ayıran
kural (hızlı kuyruk, `ON_EK_KAT`, `onekSec`) iki turdur okuyucunun kendi kodunu bozuyordu (tuş olayı kipinde: 6 karakterlik
kod ilk karakterden sonra 45/0 ve 75/10 ms takılmada okutma sayılmıyor, karakterleri adet kutusuna yazılıyor ve Enter formu
gönderiyordu; 9 ve 14 haneli sayısal kodda ilk hane kutuda kalıyor, kuyruk yanlış EAN okunuyordu; dize biçimi ayrı, dördüncü
turda). Algılayıcı ilk sürümün ortalama kuralına
döndü: dizi en az 6 karakter ve ardışık aralıkların ortalaması en çok 35 ms ise okutma, tek takılma ortalamada erir; yutma
ve geri yazma kuralları, dize biçiminin iki saatli son eki, öbür kutuların hariç tutulması ve ilk turun öteki düzeltmeleri
yerinde. **Kısıt (belgede):** okutmadan 100 ms'den kısa önce elle basılan tuş koda karışır; kod sağlamayla reddedilir ya da
bilinmeyen barkod olur, tuş adet kutusuna yazılmaz (TC21'de okutma fiziksel tetikle yapılır, tetik basılıyken 100 ms içinde
ekrana yazmak pratikte olmaz). Tarayıcı denemesi 63 adım (yeni takılma adımları 14, önek adımı kısıta çevrildi).
Dördüncü tur (11 Ara, doğrulayıcının üç bulgusu, ana oturumun kararlarıyla): (1) Sessizlik zamanlayıcısı tuş damgasına
kuruluyordu, sayfa tuşu damgasından 10-30 ms sonra işleyince (Android'in giriş gecikmesi) 100 ms'den kısa takılmada kod
bölünüyordu (adet '14' ve okunamadı, adet '1965432' ve form gönderildi, 14 hanenin kuyruğu geçerli EAN-13 okundu; Chromium'da
sabit 20-40 ms gecikmeyle 80 durumun 25'i). Sessizlik artık tek saatle: son karakterin işlendiği an (`TusGirdisi.islenme`,
`performance.now()`) + 100 ms; kopma tuş damgalarında kaldı. Aynı 80 durum düzeltmeden sonra 80/80. Kalan kısıt (belgede):
gecikme takılmayla birlikte büyüyüp sayfa 100 ms'den uzun sessizlik görürse (90 ms takılma + 15 ms ek gecikme) kod yine bölünür.
(2) Ortalama tek takılmaya dayanıklı: `KOPMA_MS`'yi geçmeyen en uzun tek ara dışarıda (`okutmaOrtalamasi`, en az iki ara
kalır); 30 ms akışta 6-14 karakterlik kodun tek 60-95 ms takılması kodu adet kutusuna yazıyor, Enter formu gönderiyordu.
İnsan yazımı (40/50/60/80 ms, 6-13 karakter, tek uzun arayla) eşiğin altına inmez (birim testi). DataWedge "Inter character
delay" önerisi: 0 ms (varsayılan), karakter düşerse 10, en çok 20 ms; 30 ms önerisi kalktı. (3) Dize biçiminde sayı kutusu
(`type=number`, `inputmode` numeric/decimal) en az 6 karakterlik her metni okutma sayar (`sayiKutusu`,
`kutudaMetinOkutmasi`): 965432, 196385074, 14006381333931 ve AB-123 adet kutusuna yazılıyor, Enter formu gönderiyordu.
Düz yazı kutusunda 8/12/13 hane kuralı kaldı; **kısıt (belgede): 8, 12, 13 hane dışındaki sayısal kod ve harfli kod düz yazı
kutusunda dize biçiminde kutuya yazılır**. Önceki turların "9/14 haneli kod adet kutusuna yazılmaz" iddiaları tuş olayı
kipi içindi; dize biçiminde bu turdan önce doğru değildi. Tarayıcı denemesi 112 adım (yeni 49: giriş gecikmeli 24,
20 ms akış + tek takılma 18, hızlı daktilo 1, sayı kutusunda dize 4 + Android 1, düz kutu kısıtı 1; eski kodda 24'ü
düşüyor). Doğrulayıcının matrisi (adet kutusu, 12 kod, 0/5/10/30 ms akış, 40-95 ms tek takılma) 1344/1344, önce 113 düşen.
Beşinci tur (11 Ara, doğrulayıcının iki bulgusu): (1) Damga aralığı 90-95 ms olan takılmadan sonra giriş gecikmesi 6-10 ms
büyüyünce sayfa işlenme saatinde 100 ms'yi aşan sessizlik görüyor, zamanlayıcı diziyi kesinleştiriyor ve kod bölünüyordu
(adet '1965432' ve form gönderildi, adet '14', 14 hanenin kuyruğu EAN-13 okundu). İşlenme saatindeki sessizlik eşiğine pay:
`SESSIZLIK_PAYI_MS = 50`, zamanlayıcı son karakterin işlenmesi + 150 ms'de çalışır; kopma damgada `KOPMA_MS` 100 kaldı.
Bedeli: son eksiz okutma 50 ms geç kesinleşir. Kalan kısıt (belgede): takılmadan sonra gecikme 50 ms'den çok büyüyüp
işlenme aralığı 150 ms'yi bulursa kod yine bölünür. Doğrulayıcının düzeneği önce/sonra: tekrar.mjs 14/42 → 42/42,
gecikme.mjs 29/36 → 36/36 (ana oturum yeniden koştu). (2) Belgede sayı kutusu kısıtı "en az 6 karakterlik" oldu. Tarayıcı
denemesi 200 adım (yeni 88: büyüyen gecikmeyle 75/90/95 ms takılma, Enter'lı, Tab'lı, son eksiz; paysız kodda 40'ı düşer).

**KP-48a mağaza sayımı, okutma (11 Ara):** dal `magaza-sayim`, `stok-kasa-uclari`'nın (KP-46b) üstünde, `origin/barkod-okuyucu`
(KP-47a) birleştirilerek (14 Ara'da #467 ile ana dala girdi; göç yok, sürüm 0.71.0). Mağaza şubesinde (perakende, stok açık) **Stok › Sayım**
ve telefonun alt çubuğunda ilk sırada **Sayım**: Sayımlar (durum, tür, açan; KP-48b'nin düğmeleri yok), Sayım aç (tam ya da
bölüm, kategori ağacı; açılış sayımı yalnız yönetici ve müdüre ve uygulanmış sayım yokken, veri katmanı da denetler), sayım
ekranı (okutma kutusu ve klavye gibi okuyucu, son okutmalar, sayılan ürün ve adet, bölüm etiketi, son okutmayı geri al, satırda
elle adet, bekleyen kuyruk ve gönderilemeyenler). Ekranlar şubenin dilinde (Kenya'da İngilizce), çerçeve Türkçe. Oturumlu üç uç
`/api/magaza/sayim/olaylar` (200 okutma ya da tek düzeltme), `belge`, `sozluk` (ETag); kafe şubesinde mağaza tablolarına sorgu
yok (sorgu günlüğüyle test). Çevrimdışı kuyruk IndexedDB'de (yoksa localStorage), kişi ve belge başına; sıra korunur, aynı
kimlik bir kez, reddedilen ayrı listede, üstel geri çekilme. Kör sayım: sayfa, uçlar ve sözlükte beklenen, fark, stok, fiyat
yok (yetkili için de). Tuzla, Marina ve Tümü'nün menüsü aynı (altın test ve yeni menü testi); palet ve asistan değişmedi
(asistan KP-48b ve KP-49'dan sonra). Ölçüm ve sözleşme docs/MAGAZA-STOK.md §10: 3.500 ürünlük sözlükte 320 px telefonda okutmadan satıra p95 2,9–5,4 ms, 4x CPU
yavaşlatmayla 13,2–25,6 ms (hedef 100 ms; dört koşu, 12 Ara). Kör sayım değerle de sınandı: kasanın stok özeti ve sayımın
beklenen/farkı veritabanındayken o sayılar uçlarda, sözlükte, sayfanın HTML'inde ve RSC yükünde yok. Kararlar: başka hesabın kuyruğu `baska_kullanici`
(başkasının adına yazılmaz); metre ve kilo ürünü telefonda uyarılır, kuyruğa girmez; UPC-A/E ile EAN-13 eşlemesi yok; `cihazAdi`
boş; CSP değişmedi; sözlükte arşivdeki ürün var; `MAGAZA_PATHS` personel ve müdürün açık yollarında, `STAFF_PATHS`'te değil
(KP-56 rol tablosunu kesinleştirir); ROLLER.md'nin `stok.say`/`stok.onay` satırları asistan gelene dek yorumda
(`knowledge-data.ts` değişmedi). **İnceleme düzeltmeleri (12 Ara):** yinelenen olay da ürününü ve toplamını döner (yanıt
kaybından sonra ekrandaki toplam ve ilerleme eksik kalmaz; başka sekmenin boşalttığı kuyruk ekranı yeniden okutur); telefonda
kalan öbür kuyruklar Sayımlar'da ve sayım ekranında görünür (kişinin kendi kapanmış sayımınınki arka planda gönderilip
"yazılamadı" olur, başka hesabınki yalnız sayıyla; çıkışta bekleyen varsa sorulur); Bölüm ve adet kutusu DataWedge'in dize
biçimini okutma sayar; sayım sürerken katalogda karşılığı oluşan barkod için sözlük ETag ile yenilenir; sekme başlığı şubenin
dilinde. Adres kafe kapsamında boş durumla açılmaya devam eder (bilinçli; §10). **TC21'de denenecek:** gerçek DataWedge ile
sayım ekranında art arda aynı ürün, dize biçimi Bölüm kutusundayken ve çevrimdışı kuyruk.

**KP-48b sayımın bitişi ve onayı (12 Ara):** dal `sayim-onay`, `magaza-sayim`'ın (KP-48a) üstünde (14 Ara'da #467 ile ana dala girdi; göç 0132
yalnız ekleme, sürüm 0.72.0). Bitir sayım ekranında ve Sayımlar satırında: pencere okutan cihazları kişi, cihaz adı, son gönderim
ve telefonda bekleyenle listeler; hâlâ okutan ya da kuyruğu dolu telefonu adıyla uyarır, engellemez; kasanın stok uyarısı da
orada. Telefon her gönderimde kuyruğunu bildirir (`kuyrukta`, isteğe bağlı; cihaz başına `magaza_stok_cihazlari`). Bitince okutma
kutusu kapanır, sayan "Sayım bitti, yetkili onaylayacak" görür; kalan kuyruk geç gelen olarak gider. Yetkiliye fark listesi
(süzgeçler, arama, sayfa; telefonda kart, bilgisayarda tablo; özet fark olan, eksik, fazla; para yok), onay (Değiştirme ya da
Sıfırla, varsayılansız; "Onay geri alınmaz; kasa uygulamadan önce geri çekebilirsiniz"), saymaya devam, iptal ve geri çekme
(neden zorunlu, hazır nedenler); uygulanmışta "Kasa uyguladı: geri çekilemez" ve uygulanmayan satırlar. Her eylem belgenin
sürümünü taşır ("Belge değişti, yeniden yükleyin"). Kör sayım sayfa, RSC, eylem ve uçlarda değerle sınandı. 12.000 ürünlük
fark listesi sunucuda süzülür: sayfa 49–90 ms ortanca, 12 KB (bütün belge 4 MB). Tarayıcı denemesi
`scripts/magaza-sayim-onay-e2e.ts` 59 denetim geçti; docs/MAGAZA-STOK.md §11. İptal ve geri çekmede neden bilerek zorunlu
(kararda isteğe bağlıydı; sözleşme `neden` istiyor).

**KP-49 mal kabul ve stok çıkışı ekranları (12 Ara):** dal `mal-kabul`, `sayim-onay`'ın (KP-48b) üstünde (14 Ara'da #467 ile ana dala girdi; göç
yok, sürüm 0.73.0). Mağazada Mal kabul ve Stok çıkışı listesi, açma formu ve belge ekranı (`/panel/magaza/mal-kabul`,
`/panel/magaza/stok-cikisi`); okutma sayımın ekranı, kuyruğu ve telefon ucuyla (sözleşme `v: 1` aynı, GET belge yanıtına yalnız
`tur`). Kurallar veri katmanında: ithalat ve tedarikçi belge no ister, tedarikçi ayrıca adı, düzeltme not; çıkışta kayıp ve
diğer not ister; aynı belge numarası uyarır, engellemez; bilinmeyen barkod ve arşivdeki ürün Tamamla'yı durdurur ve nedeni yazılır;
mal kabulü sayan tamamlar, çıkışı personel hazırlar, yetkili tamamlar ("Onay bekliyor"); Tamamla, iptal ve geri çekme sürümü
taşır. Menü: Stok grubunda Sayım, Mal kabul, Stok çıkışı; telefonda personel ve müdüre Mal kabul ikinci hücre; Zayi perakendede
kapalı; kafenin menüsü ve paleti aynı. Testler `tests/magaza-mal-kabul.test.ts`, `tests/magaza-mal-kabul-db.test.ts`; tarayıcı
denemesi `scripts/magaza-mal-kabul-e2e.ts` 83 denetim geçti, KP-48b denemesi geçti; KP-48a denemesinin 4x CPU ölçümünde okuyucu
kodu bölündü (üç denetim), taban dalda da aynı makinede aynısı düştü; docs/MAGAZA-STOK.md §12. Sonradan kapananlar: numune ayrı neden
(S-14, 0.106.0), kapalı
ekranın kartı şubenin dilinde (0.110.1), kataloğun "malkabul" satırı (PN01, 0.94.2), rol tablosu (KP-56, 0.79.0).

**KP-23 perakende ürün ekranı (12 Ara):** dal `perakende-urunler`, `mal-kabul`'ün (KP-49) üstünde (okanberk-dev/lafmaliyet#462, 14 Ara'da
#467 ile ana dala girdi; göç 0133
yalnız ekleme: ürün geçmişi tablosu; sürüm 0.74.0). Mağazada **Ürünler** (`/panel/magaza/urunler`, `katalog.yonet`): arama
(ad, SKU, barkod; okuyucu), durum süzgeci, sayılı kategori ağacı (telefonda açılır liste), 50'lik sayfa, fiyat ve rozetli
satırlar; yeni ve düzenleme formu (açılır KRA bölümü, nitelik satırları, kategori önerisi, barkod sağlama uyarısı kaydı
engellemez; alış maliyeti yalnız yöneticide); onaylı arşiv, çeşitler ve geçmiş. Düzenleme sürümü taşır ("Ürün siz düzenlerken
değişti: yeniden yükleyin"). Toplu işlem: fiyat, ±%, indirim, indirimi kaldır, vergi kodu, sınıflandırma kodu (seçime ya da bir
kategori düğümüne), en çok 5.000; önce önizleme, sonra tek işlemde uygulama; arada değişen ürün atlanır ve sayılır; her ürüne
geçmiş satırı ve bir özet satırı. **Ürün bul** (`/panel/magaza/urun-bul`, `katalog.yonet` ya da `stok.say`): açılınca okutma
kutusunda odak; kart fiyat, çeşitler ve son bilinen stok (`stokOzeti().gercek`, saat şubenin saat diliminde); arşivdeki ürün
"Arşivde", bilinmeyen kod "kataloğda yok" (`katalog.yonet`'e "Ürün ekle"); maliyet yok, düzenleme yok; oturumda son 10 okutma.
Kör sayım açıkken son bilinen stok `stok.onay` olmayana sayısız gelir (sunucuda). Fiyat yazanlar bugünkü gibi (müdür kendi
mağazasının fiyatını yazar; kimin fiyat yazacağı ve maliyeti göreceği KP-56'da kesinleşir). Menü: Ürünler katalog grubunda;
telefonun alt çubuğunda personele Sayım ve Ürün bul (boş hücre yok); palette ikisi; kafenin menüleri bayt bayt aynı. Ölçüm
`scripts/perakende-urun-olcum.ts`, 3.500 ürün (ortanca / p95 ms): liste ilk sayfa 4,3 / 12,5, arama 5,0 / 8,6, barkod 5,3 /
8,1, ağaç 10,0 / 12,1, Ürün bul kartı 7,8 / 11,6, toplu önizleme 26,1 / 54,5, 3.464 ürüne toplu uygulama 631 / 688; dizin
gerekmedi. Testler `tests/magaza-urun.test.ts`, `tests/magaza-urun-db.test.ts`; tarayıcı denemesi `scripts/magaza-urun-e2e.ts`
100 denetim geçti (320 ve 768 px dokunmatik, 1280 px masaüstü; Turbopack derlemesiyle, çünkü Tailwind yalnız Turbopack'te
işler), KP-48a, KP-48b ve KP-49 denemeleri yeniden geçti; docs/PERAKENDE-KATALOG.md §9. Asistanın bilgi tabanı değişmedi
(ROLLER.md satırı yorumda). İnceleme düzeltmeleri: ürün formu okuyucuya bağlı (formdayken okutulan kod Barkod alanına
gider, odaktaki kutuya yazılmaz; yazı kutusunda Enter kaydetmez); Ürünler'in kutusunda yalnız barkodun tam eşleşmesi ürünü
doğrudan açar (stok kodu listede başıyla aranır); yuvarlamada kaybolan indirim (1 KES'e %15) ürünü atlar; bölüm sayımına
okutulan kapsam dışı ürünün adedi de sayana gizli. Açık kalan (KP-56'nın tablosunda karar): bölümün dışındaki ürünün adedi,
sayıma okutulmadan önce Ürün bul'da görülebilir (plan §9 s.16 yalnız kapsamdakini gizler).

**KP-21 toplu içe aktarma (13 Ara):** dal `perakende-ice-aktarma`, okanberk-dev/lafmaliyet#465 (14 Ara'da #467 ile ana dala girdi;
taban `perakende-urunler`, #462; göç 0134 yalnız ekleme: `perakende_ice_aktarmalar` ve `perakende_ice_aktarma_urunleri`;
sürüm 0.75.0). Mağazada Ürünler başlığında **Import** (`/panel/magaza/urunler/ice-aktar`, `katalog.yonet`; menüye ve palete
girmez): bugünkü katalog .xlsx olarak indirilir (Panel ID sütunu, kod sütunları metin biçiminde, Instructions sayfası;
müdürünkinde Cost yok), düzenlenip .xlsx ya da .csv olarak yüklenir (4 MB, 10.000 satır; dosya sunucuda okunur, .xlsx'in
açılmış boyutu sınırlı); önizlemede sayaçlar, ilk 100 hata, 50 uyarı ve 50 değişiklik (eski → yeni); onay penceresiyle
uygulama; hatalı satırlar dosyası (düzeltilip olduğu gibi yeniden yüklenir) ve tam rapor indirilir; son 10 içe aktarma;
sonuç `?aktarma=<id>` ile yeniden açılır. Kurallar: Panel no, yoksa barkod ve SKU birlikte eşler; sıfırı düşmüş rakam kodu
eşdeğeriyle eşleşir (uyarı, saklı değer değişmez); takas yok; boş hücre değiştirmez, "-" temizler; tarih hücresi, bilimsel
gösterim ve sonuçsuz formül satırı durdurur; hatasız satırlar tek işlemde yazılır, hatalılar nedenleriyle listelenir;
önizleme = uygulama (plan karması; katalog arada değiştiyse hiçbir şey yazılmaz, "yeniden önizle"); aynı dosya yeniden
yüklenince 0 işlem. Geri alma yalnız son içe aktarmada, 7 gün içinde: eklenen ürün arşivlenir (silinmez), güncellenenin
yalnız değişen alanları döner; sonradan değişen, eski kodu başkasına geçen ve stok belgesine ya da sayım okutmasına girmiş
eklenen ürün atlanır; geri almayla arşivlenip dokunulmamış ürün sonraki içe aktarmada arşivden döner. Alış maliyetini yalnız
yönetici içe aktarır (müdürün Cost sütunu notla yok sayılır, müdürün indirdiği hiçbir dosyada maliyet yok); maliyetli içe
aktarmayı yalnız yönetici geri alır. Ürün geçmişine var olan türler toplu ("import" / "import undone" rozeti), işlem geçmişine
ürün başına satır ve "Perakende içe aktarma" / "Perakende içe aktarma geri alındı" özeti. Ölçüm
`scripts/perakende-urun-olcum.ts` (ortanca / p95 ms, 5 tekrar): 3.500 satır önizleme 342 / 369, 3.500 güncellemenin
uygulanması 979 / 1.016, ikinci önizleme (0 işlem) 292 / 344, geri alma 646 / 664, 3.500 yeni ürün 1.231 / 1.344, onun geri
alınması (arşiv) 694 / 743 (hedefler 2 ve 3 sn); 10.000 satır önizleme 724, uygulama 3.789; 10.000 ürünün katalog dosyası
base64 0,90 MB, raporu 0,56 MB; en yüksek rss 499 MB; dizin gerekmedi. Testler `tests/perakende-ice-aktarma.test.ts` (72
test: ayrıştırma, eşleme, plan, dosyalar; 3.500 ürünlük indir-yükle gidiş-dönüşü 0 işlem), `tests/perakende-ice-aktarma-db.test.ts`
(18 senaryo; Tuzla ve Marina'nın verisi önce ve sonra aynı); tarayıcı denemesi `scripts/magaza-urun-e2e.ts` 163 denetim geçti
(10. adım içe aktarma: 320, 768 ve 1280 px, BOM'lu ";" CSV, 3.500 satırla uygula ve geri al; KP-23'ün adımları yeniden
geçti); docs/PERAKENDE-KATALOG.md §10. İncelemenin doğrulanan bulguları düzeltildi (13 Ara): zip sınırı EOCD'nin bütün
alanlarına bakar (tek disk, ZIP64 yok, dizin tam EOCD'de biter, sayılmamış merkezi kayıt yok), exceljs'in zip okuyucusunun
(JSZip) sınırdan farklı okuyabileceği zip açılmaz (sayılmamış kayıt, önde yem, ZIP64'e geçiren alan; 50 MB'lık bombalarla
testte); virgüllü ve eksi üslü bilimsel kod ("8,68E+12", "8.68E-3") hata; sonuç görünümünde "Choose another file" seçilen
dosyayı önizler (gezinme yok, adres `history.replaceState` ile ekrandaki aktarmayı gösterir, sayfa yenilenince taslak kalır);
uygulama ve geri alma hatası görünür alana gelir, odak "Preview again"e geçer; Türkçe şubede "Aç" bağlantısı 44 px. Asistanın bilgi tabanı değişmedi (ROLLER.md satırı yorumda, katalog notu bilgi
tabanının dışında). İçe aktarma ekranı para birimine hazır sayıldı (`ekran-para`); Türk lirası şubesinin dosyasından atılan
"TL" ve "₺" işaretleri gerekçeli istisna. KP-22 notu: geri almanın arşivlediği ürün kasaya arşiv olarak iner, sonraki içe
aktarmayla arşivden dönen ürün yeniden iner; KP-22 bunu sınamalı. `cikti-para` notu: yeni belge ucu yok, indirmeler sunucu
eyleminden base64 döner; `cikti-para` dalları (`ad-esleme-sube`, `tumu-eposta-asistan-mcp`) birleşince kayda girecek uç
yok, yabancı şubede (KES) indirme bilerek açık. Sahibe sorular (varsayımla ilerlendi; yanıtlar yalnız sabit ve metin
değiştirir; §10.13): (1) madamecoco.co.ke'nin gerçek ürün dışa aktarımı ve platformu, kasanın fiyatı "Sale" mi "Regular" mı
(varsayım: şablon ve tartışmasız eş adlar; site profili örnek gelince KP-21b); (2) hatalı satırlar atlanıp geçerliler
yazılsın mı (evet, sayı onay penceresinde); (3) "boş = değiştirme, - = kaldır" (evet); (4) geri alma 7 gün ve yalnız son
içe aktarma, eklenen ürün arşivlenir (evet); (5) müdür maliyetsiz içe aktarsın mı (evet; KP-56'da kesinleşir); (6) fiyat 0 ve
yarıdan çok değişim uyarı mı ret mi (uyarı); (7) ilk içe aktarma işlem geçmişine yaklaşık 3.500 satır yazar (toplu işlemin
emsaliyle evet; istenirse yalnız özet ve fiyat satırı).

**KP-48c dosyadan açılış sayımı (13 Ara):** dal `dosyadan-acilis-sayimi`, okanberk-dev/lafmaliyet#467 (14 Ara'da birleşti; taban `perakende-ice-aktarma`,
#465; göç yok; sürüm 0.76.0). Kâğıtta ya da el okuyucusuyla yapılmış açılış sayımı .xlsx ya da .csv dosyasıyla sayıma eklenir:
yalnız açılış sayımında, yalnız `stok.onay` (yönetici, müdür) ve yalnız sayım sürerken; sayım ekranında yalnız o zaman "Load
counts from a file" bağlantısı (sayfa istemciye yalnız bir bayrak verir). Sayfa `/panel/magaza/sayim/[id]/dosya` (menüye,
palete, Yardım'a ve asistana girmez; kapı sayım sayfalarınınki, personel ana ekranına döner, kafede ve "Tümü"de tek cümle):
şablon indirme (başlıklı BOM'lu CSV, şubenin dilinde), önizleme (sayaçlar, en erken ve en geç an şubenin saatiyle, önce sorunlu
satırlar nedenleriyle, 200'er satır ve "Show more"), sorunlu satır varsa "Skip the M rows with problems and load the rest"
işaretlenmeden yükleme kapalı, çift tıklamada tek yükleme, sonuç görünür alanda ve `aria-live`, yüklenmiş dosyalar listesi ve
onay pencereli "Undo this file". Kurallar: sütunlar başlıkla (Barcode/SKU, Quantity, Counted at, Section; Türkçe eş adlar), en
çok 20.000 satır; an ofsetsizse şubenin saat diliminde, gün önce; gelecek an hata, **alt sınır yok** (belgenin açılışından
önceki an kırpılmaz, sözleşme › Saat ve sıra), bir yıldan eski uyarı; bilinmeyen barkod yazılmaz, "Unknown barcode: not in this
shop's catalogue" nedeniyle listelenir; metre ve kilo ürün, kesirli, eksi ve binlik ayırıcılı adet hata, sıfır uyarı ve
yazılmaz; zaten sayılmış ürün uyarı (dosya üstüne ekler). Yükleme planı kilit altında yeniden kurar, önizlemenin özeti tutmazsa
hiçbir şey yazmaz ("preview again"); olaylar mevcut çekirdekle tek işlemde, dosyadaki anla, belirleyici kimlikle (aynı dosya
ikinci kez 0 yazar), cihaz `dosya:<özet>` (Bitir'in listesinde "File: …", geride kalan cihaz uyarısına girmez). Geri alma
dosyanın olaylarını tek işlemde geri alır (telefonunkiler değişmez), dosya yeniden yüklenebilir. İşlem geçmişine "Açılış sayımı
dosyadan yüklendi" ve "Dosyadan yüklenen açılış sayımı geri alındı". Ölçüm (3.500 satır, ortanca / p95 ms): .xlsx önizleme 203 /
355, .csv önizleme 113 / 156, .xlsx yükleme 809 / 1.092, .csv yükleme 828 / 862 (hedefler 1,5 ve 3 sn); tarayıcıda 320 px'te
seçimden önizlemeye 308 ms. Testler `tests/magaza-sayim-dosya.test.ts` (veritabanısız), `tests/magaza-sayim-dosya-db.test.ts`
(10 senaryo); tarayıcı denemesi `scripts/magaza-sayim-dosya-e2e.ts` 77 denetim geçti (320, 768 ve 1280 px; ilk sürümde 64);
KP-48a (53) ve KP-48b (62) denemeleri aynı derlemeyle geçti; docs/MAGAZA-STOK.md §13. İncelemenin beş bulgusu düzeltildi: yalnız
görünmeyen karakter taşıyan barkod hücresi boş sayılır, ürün stok koduyla eşlenir (önceden satır "geçerli" görünüp
yazılmıyordu); geri alma isteği yolda düşerse pencere kapanır ve "Couldn't undo…" görünür alanda; yazımdan sonraki liste ya da
önizleme isteği düşerse başarı yerinde kalır, listede not ve "Refresh the list"; dosya seçilince belleğe alınır (önizlemeden
sonra diskte düzeltilen dosyayı Chrome göndermiyordu); sayım başka yerden kapanınca dosya seçme düğmeleri ve atla kutusu kalkar.
Asistanın bilgi tabanı değişmedi (eylemler ASISTAN-ISLEMLER'de tablonun dışında). Açık notlar: açılış sayımı hep tam sayım
olduğundan "bölümün dışında" uyarısı bugün çıkmaz; kafe şubesinde eylemin reddi genel cümleyle ("genel" kodu) döner (kafe
sayfası zaten tek cümle çizer, eyleme inilmez); 12.000 ürün sınırının dosya hatası yalnız saf testte sınanır; dosyanın tek
satırındaki 100.000'den büyük adet telefondan elle düzeltilemez (telefonun adet kutusunun sınırı): dosya geri alınıp düzeltilmiş
dosya yüklenir. Sahibe sorular (varsayımla ilerlendi): (1) dosyada sayım zamanı sütunu yoksa formdan tek an girilsin mi
(varsayım: hayır, sütun zorunlu: plan "dosyadaki an"); (2) bilinmeyen barkod telefondaki gibi ürünsüz olay olarak mı yazılsın
(varsayım: yazılmaz, nedeniyle listelenir); (3) sıfır adetli satır "sayıldı, sıfır" mı (varsayım: olay modeli sıfırı taşımaz,
satır yazılmaz; sayılmayan ürün onaydaki "Sıfırla" kararıyla sıfırlanır); (4) yalnız açılış sayımı mı (varsayım: evet, plan
böyle).

**KP-56 mağaza yetkileri (13–14 Ara):** dal `magaza-yetkileri`, okanberk-dev/lafmaliyet#469 (14 Ara'da birleşti; göç
yok; sürüm 0.79.0: 0.77.0 gün iadelerine, 0.78.0 sade Vergi bölümüne ayrıldı, birleştirmede onlardan sonra gelir). Mağazada kim
ne görür, ne yapar: rol × ekran × eylem tablosu kodda tek kaynak (`src/lib/perakende/magaza-yetkileri.ts`; hücreler
`can`/`canOpen`'dan türer, sahip S13'te "yalnız yönetici" derse `katalog.yonet`'ten müdür çıkar, tablo kendiliğinden değişir) ve
belgede docs/MAGAZA-STOK.md §14 (tablo ve telefon alt menüsü kodun ürettiğiyle birebir, testle). ROLLER.md'den "geçici"
ibaresi kalktı, katalog satırı ve yorum bloğu §14'e işaret eder; SUBE.md (şubesiz kuralı), BUGUN.md (Mağaza şubesinde),
PERAKENDE-KATALOG.md §4 güncellendi; asistanın bilgi tabanı yeniden üretildi (ROLLER, SUBE, BUGUN). **Şubesiz kuralı**
(mağaza ve yurt dışı şubesi): (a) personel ve müdürün şubesi böyle şubeden boşaltılamaz, açık şubelerin hepsi mağaza ya da yurt
dışıysa yeni hesap şubesiz açılmaz; (b) şubesiz personelin seçicisi mağazayı göstermez, seçimi kabul etmez; (c) şubesi pasife
alınan mağazanın personeli müdürün emsaliyle oturumsuz, girişte nedeni söylenir, bildirim almaz (kafe personeli bugünkü gibi
"Tümü"ye düşer); (d) şube kurulumu şubesiz hesabı mağazaya bağlar; (e) mağaza ekranları şubesiz kişiye veri katmanına inmeden boş
durum verir, menü, palet ve alt menü mağaza öğesi göstermez. **Bugün:** mağazada "Bugün kafede" ve Bar ekranı yok; "Bugün
mağazada" kartı (şubenin dilinde): süren sayım, taslak mal kabul, yetkiliye onay bekleyen sayım ve tamamlanmayı bekleyen stok
çıkışı, vardiya; yalnız sayı ve bağlantı (veri katmanının `magazaGunu`'su). Yabancı para birimli mağazada Bugün açılır, para
kartları çizilmez, işlerde yalnız parasız ekrana gidenler kalır (ekran-para kaydında Bugün `perakende: "parasiz"`, tipi verilmeyen
çağrıda kapalı). **Alt menü** mağazada Sayım'la başlar (TRY: müdür "…, Bugün, Onaylar", personel "…, Bugün, Kasa"; KES'te
ikisi de aynı, 0.136.0); yönetici asistanla da beş hücre: son yedek düşer). Kafenin ekranları, menüsü,
Bugün'ü ve Kullanıcılar & roller ekranı aynı. Testler: `tests/magaza-yetkileri.test.ts` (saf, her hücre ve belge tablosu),
`tests/magaza-gunu.test.ts` (kart), `tests/ekran-para.test.ts` (Bugün'ün mağaza sınıfı), `tests/magaza-yetkileri-db.test.ts`
(25 senaryo: beş kişi, her eylem satırı veri katmanında, sayfa kapıları ve Bugün kartı oturumla, kayıt kuralları, şubesiz
kişinin mağazaya yazamaması); tarayıcı denemesi `scripts/magaza-yetkileri-e2e.ts` 83 denetimin hepsi geçti (320, 768 ve 1280 px; KES ve TRY mağaza, şubesiz personel,
Tuzla aynı). Kararlar ve sapmalar: haritanın KES alt menü taslağı ("…, Kontrol, Vardiya") Bugün KES'te kapalıyken yazılmıştı;
Bugün açılınca KES satırı "Sayım, Ürün bul, Mal kabul, Bugün, Kontrol" oldu. Vardiya satırı mağaza kartına taşındı (kafe kartı
mağazada yok); stoğu kapalı mağazada kart da vardiya satırı da çizilmez. Onay bekleyen sayım yalnız `incelemede` olandır (kasada
bekleyen sayılmaz). **İnceleme düzeltmeleri:** kilitsiz personel (şubesiz ya da kafe şubesi pasif) "Tümü"de mağazanın ve yurt dışı şubesinin
kontrol listesi satırlarını, zilini ve geçmişini görmez; ortak listenin şube sorusunda yalnız kafe şubeleri çıkar
(`gorunurSubeler`, `gorunmeyenSubeRet`); formun şubesi, kasa raporu, kasa, sayım, kontrol listesi cevabı ve fotoğraf yolları
böyle kişiden gelen mağaza ya da yurt dışı şube kimliğini reddeder (`formBranch`, `staffBranchRefusal`, `runBranchPick`);
asistan bilgisindeki kesik cümleler, SUBE.md'nin para tablosundaki Bugün satırı ve İngilizce kartın ekran okuyucu etiketi
düzeldi. Bilerek: şubesiz personel "Tümü"de kafenin verisini bugünkü gibi görür (kafe kuralı, KP-56'nın dışında). Sahibe
sorular (varsayımla ilerlendi; MAGAZA-STOK.md §14):
(1) S13: müdür kendi mağazasının ürününü, satış ve liste fiyatını yönetsin mi, yalnız önersin mi (varsayım: yönetir; maliyetsiz
içe aktarır); (2) S16: kör sayımda kapsam dışındaki ürünün son bilinen adedi personele açık mı (varsayım: açık; kasiyerin satış
ekranı kasanın işi); (3) pasif mağazanın personeli oturumsuz kalsın mı (varsayım: evet, müdürün emsali); (4) "böyle şubeye bağlı
yeni hesap şubesiz açılamaz" kuralının okuması: açık şubelerin hepsi mağaza ya da yurt dışıyken ret, kafe açıkken şubesiz
personel bugünkü gibi (varsayım: doğru); (5) farkın ve stoğun para değeri yalnız yöneticide (KP-24, 0.81.0 ve 0.83.0).
Bu kayıtların "sonraki" işleri de ana dalda: KP-22, KP-24a ve sayım onayı bildirimi 0.81.0, KP-24b 0.83.0, KP-47b 0.84.0, KP-20b 0.95.0.

**Kasa #307 (birleşti, 8 Ara 02:28, 0.41.0):** sahibin 7 Ara "kasayı kapatırken açık az çıksın" isteği; gün sonunda
sayılan nakit beklenenden ≥ 100 ₺ farklıysa "Farkın olası nedeni" notu: fark kart/nakit bahşiş toplamına yakınsa bahşişi
kasadan çıkan olarak girme ("Teslim ekle", Kime: Başka, bahşiş), kart slibi o kadar fazla ve nakit o kadar eksikse (ya da
tersi) yanlış ödeme türü. Adım 1'de ve özette ("Sayıma dön"); kör sayımda görünmez. **Beklenen tutar ve fark hesabı
değişmedi**, yalnız öneri (açığı gizleyen ayar yapılmaz). Kasalar gün kapalıyken kurar. Açık PR yok.
**Sahibe sorulacak:** bahşişin "Teslim ekle › Başka" ile kasadan çıkan girilmesi işletmenin kuralına uyuyor mu (bahşiş
personele nakit mi dağıtılıyor)?

**#427 (birleşti, 0.62.0):** panelin görünümü AsilPOS Admin Design Kit'e göre (sahibin 7 Ara isteği,
zip ekte geldi). Yalnız görünüm: işleyiş, veri ve göç yok. Belirteçler `globals.css`'te (ilk turda menekşe; üçüncü turda
AsilPOS'un renkleri, aşağıda; beyaz kart, kartın içinde kuyu "iç içe panel" kuralıyla, 18/22 px köşe), ortak bileşenler hap biçimli
(`ui/button`, `form`, `badge`, `segmented`, `switch`, `pagination`, `dialog`, `stat` + `accent`), kenar çubuğu yüzen 272 px
kart. Kitin ızgarası (1440'ta içerik 1104 px, kartlar arası 24 px oluk, tablo satırı 52 px,
araç çubuğu kontrolleri 40 px hap) ve telefonda 44 px dokunma alanı uygulandı; Arc grafikleri panelin belirteçlerine
bağlandı. Aynı PR iki hata düzeltir: ay sonu notlarında iki şubenin "veri yok" notu aynı anahtarla tek şube gibi
çiziliyordu (`ay-sonu-card.tsx`), Yardım'ın SSS süzgeci anahtar uyarısı veriyordu (`yardim/kasa-metni.tsx`). Ayrıntı
docs/TASARIM.md §1, §3, §6, docs/KOYU-TEMA.md başı. Yerelde 39 ekran 1440 ve 375 px'te Playwright ile ölçüldü (yatay
taşma yok, konsol hatası yok); birleşince Vercel'de yoklanır (devralan `gh pr list` ile doğrular). Aynı PR'ın ikinci
turu (sahibin 7 Ara "alt menüyü kullanışlı yap, sihirbazı gerekli yerlere ekle, bütün sayfalar telefona uysun"):
alt menüde koyu hap ve etkin sekmeye yeniden dokununca başa kayma (öğeler aynı, K19); kitin sihirbazı
`ui/wizard.tsx` Kullanıcı ekle, Yeni ürün ve Yeni tedarikçide (düzenleme pencereleri tek sayfa kaldı); telefonda
tablo hücre payı, sekmelerin alt satıra inmesi, Raporlar / İşçilik / Gelir-gider şube dağılımı / Kullanıcılar rolleri
telefona sığar, liste satırları ve küçük düzeltmeler (TASARIM.md §4 Wizard satırı, §6 Listeler). Bilinçli bırakılan:
satış eşleşme adının telefonda kırılması; giderler ve tedarikçi faturasındaki simge düğmeler (erişilebilir adları var). Üçüncü tur (sahibin 7 Ara
"renkleri ve ikonları AsilPOS'tan al, iki program uyumlu"): menekşe kalktı, renkler AsilPOS'un kendisinden (kasa
deposunun DESIGN.md "Renk sistemi", `keel.css`): sayfa `#fcfcfa`, saç telli beyaz kart (`--card-edge`, `#e9e9ea`),
kuyu `#f4f4f2`, mürekkep `#0d1012`, tek vurgu turuncu `#ff5a1f` idareli (ana düğme mürekkep, ikonu turuncu halkada;
seçili menü ikonu, odak, ciro serisi, gösterge), durumlar AsilPOS'un; `Badge tone="violet"` AsilPOS'un çevrim içi moru
(`bordo-*`). Logo: `AsilPosTile` / `AsilPosMark` (`brand.tsx`, noktalar kasadaki `ASILPOS_ISARET` ile aynı) kenar
çubuğu, üst çubuk, giriş, yardım sohbeti ve AkmanOS logo yuvasında; uygulama ikonları AsilPOS Uzaktan'ınkiler (RGBA'ya
çevrildi: Next RGB PNG'li ICO'da derleme hatası verir), `favicon.ico` `public/`'te (kökte olsa QR menüye de yazılırdı),
QR menü `src/app/menu/icon.png` ile L'Af'ta kaldı (`tests/uygulama-ikonu.test.ts`). Koyuda düşüş mercan kaldı
(AsilPOS kırmızısı 280-355° kuralına girer). "L'Affogato · Yönetim paneli" yazısı kenar çubuğunda duruyor (işletmenin
adı, K19). Aynı turda aynı görünümdeki ikinci ana düğmeler `secondary` / `dark` oldu (Hatırlatıcılarım, Ödemeler,
Komisyonlar, Paraşüt, Hesap, tedarikçi sayfası; Zayi'nin seçili günü `dark`). Telefonda panel ve AsilPOS Uzaktan ana
ekranda aynı simgeyle durur (adları farklı); sahip ayırt etmek isterse panelin simgesine küçük bir fark eklenir.

**Oturumlar:** sahip yerleşik tarayıcıda Yönetim konsoluna, Asil yönetim paneline ve AsilPOS Uzaktan'a girdi (parola sahipte;
ajan girmez). Durum e-postası Gmail bağlantısı olmadan gönderilemiyor. Oturuma bağlı kurulu görevler oturum kapanınca ölür,
halef yeniden kurar.

## Kenya perakende (Madame Coco): ana dalda olanlar ve kalanlar (10 Aralık 2026)

Plan ve görev tanımları kasa deposunda: `docs/09-KENYA-PERAKENDE.md` (§4 görevler, §5.1 panelde para birimi sırası,
Durum tablosu); kasanın kalanları orada `docs/KALANLAR.md` › "Kenya perakende". Bu bölüm yalnız panelin "ne ana dalda, ne
kaldı" kaydıdır; ayrıntılar yukarıda §1'in Kenya kayıtlarında ve `docs/SUBE.md`, `docs/PARA-BICIMI.md`, `docs/ASILPOS.md`'de.

**Ana dalda (merge commit ile; Tuzla, Marina ve "Tümü" çıktıları sabitleyen testlerle aynı):**

| PR | İş | Sürüm |
| --- | --- | --- |
| #437 | Şubeye ülke, para birimi, iş türü; profil yanıtları; Yeni şube sihirbazı; sahiplik (KP-2, KP-3, KP-42 … KP-44; göç 0127); P0 açılış kapısı | 0.66.0 |
| #438 | İş türüne göre ekranlar, örtük Tuzla bağı (KP-10) | 0.67.0 |
| #439 | P1: Tuzla ve Marina çıktılarını sabitleyen testler; "Kenya şubesi var" ölçümü | test |
| #440 | P2: gün yükünde para birimi ve mobil para, kabul kapısı, para birimi kilidi, hesap sözleşmesi | 0.67.1 |
| #441 | P3: dönüşmemiş para ekranları yabancı para birimli şubede kapalı | 0.67.2 |
| #442 | P4: "Tümü" yalnız ana para birimini toplar; seçicide ayrı grup | 0.68.0 |
| #443 | P5: para biçimleyicisinin temeli (`paraBicimi`, `seciliPara`, `SayfaParasi`, `useParaBicimi`) | 0.68.1 |
| #445 | P6: ekran dışı çıktılar (özet e-postaları, asistan, MCP, dışa aktarım, muhasebe paketi) farklı para birimlerini toplamaz | 0.70.3 |

**Durum (15 Aralık 2026):** P7 (#451) ana dalda (§0a). P8 ana dalda: #478 (temel), #480 Kasa raporu 0.85.0, #481 Bugün
0.86.0, #482 zil, asistan ve gün sonu 0.87.0; mobil para satırı #484 0.88.0 (§0a). P9 ana dalda: #487 0.89.0, Kenya
şubesi açılır (§0a "Kenya P9"). P10a ana dalda: #489 0.90.0, Genel bakış, Satışlar ve Gelir-gider Kenya'da şilinle
(§0a "Kenya P10a"). P10b ana dalda: #492 0.91.0, Sabit giderler, Aylık harcamalar, Zayi & ikram ve Kayıp önleme
Kenya'da şilinle (§0a "Kenya P10b"). P11: #494 0.92.0, Genel bakış ve Gelir-gider'de KDV hariç ciro ve kayıtlı
giderlerle kâr (§0a "Kenya P11"). P10c (#497, 0.92.3) ve P12 (#499, 0.93.0) 16 Ara'da ana dala girdi (§0a).

**Kapılar (kod sabiti):** `SUBE_ACILABILIR_PARA_BIRIMLERI` P9'da açıldı (`["TRY", "KES"]`; Kenya şubesi açılır).
`GUN_KABUL_PARA_BIRIMLERI` P12'den beri aynı dizi: Kenya şubesinin günü kabul edilir (16 Ara'dan beri ana dalda).

**Sırası (hepsi ana dalda):**

1. **P7 ad eşlemesinin şube ayrımı:** ana dalda (`ad-esleme-sube`, okanberk-dev/lafmaliyet#451, 0.70.4, 14 Ara; §0a ve §1'de
   kaydı): yabancı şubenin satırı hiçbir ad, kalem ya da site yolundan Türkiye ürününe bağlanmaz, elle bağlama reddedilir,
   ad hafızası işletme geneli kalır. P12'nin koşulu.
2. ~~**P8:** Bugün, Kasa raporu (mobil ödeme ayrı satır), gün sonu e-postası, zil ve asistanın tutar metinleri şubenin para
   biriminde~~ yapıldı (15 Ara; §0a "Kenya P8"). P12'ye bıraktıkları orada.
3. ~~**P9:** açılış kapısına KES~~ yapıldı (15 Ara, #487 0.89.0; §0a "Kenya P9"). P10'a bıraktıkları orada.
4. ~~**P10a:** Genel bakış, Satışlar, Gelir-gider~~ yapıldı (15 Ara, #489 0.90.0; §0a "Kenya P10a"). ~~**P10b:** Giderler,
   Harcamalar, Zayi, Raporlar~~ yapıldı (15 Ara, #492 0.91.0; §0a "Kenya P10b"). ~~**P11:** yabancı şubede KDV
   hariç ciro ve kâr~~ yapıldı (15 Ara, #494 0.92.0; §0a "Kenya P11"). ~~**P10c:** para kapıları~~ yapıldı (16 Ara,
   #497 0.92.3; §0a "Kenya P10c"). ~~**P12:** para sızıntısı taraması CI'da, sonra kabul
   kapısına KES~~ yapıldı (16 Ara, #499 0.93.0; §0a "Kenya P12").
5. 16 Aralık planının Kenya dilimleri (PN01–PN16) de ana dalda (0.94.2–0.98.0); koşula bağlı kalanlar §0'da "Koşula bağlı". KP-51'in
   denetimi P9'da bitti (bilgi kartı
   PN04'te); barkod okuyucu (KP-47), perakende kataloğu (KP-20, KP-21, KP-23) ve mağaza stoğu (KP-45 … KP-56) ana dalda
   (§0a); KP-20b'nin panel payı PN07 (0.95.0).

**Bilinen küçük açıklar:** başka sekmede değişen şube seçici ve zil eyleminin kütüğü her çağrıda okuması 0.96.2'de (PN16) kapandı;
adreslerin hepsi öbür şubeye bağlıyken sabah işinin "kısmen" sayılması bilerek kalır (MANTIKSIZLAR.md). Yurt dışı şubenin çalışanı
Türkiye'nin SGK oranlarıyla hesaplanır (ülkeye göre
bordro şimdi değil, S-09).

**Madame Coco bitirme planı (21 Aralık):** M-P1 ve M-P3 ana dalda (#596, 0.125.0); Satışlar sayfası, stok uyarıları ve
açılış sayımı da (#598, 0.129.0).

- M-P1: her mağaza ve yurt dışı şubesi Uzaktan'a kendi anahtarıyla bağlanır. Kural, sahibin adımları ve anahtar
  değişiminin sırası docs/ASILPOS.md › Şubenin Uzaktan anahtarı'nda.
- M-P3: o şubelerin kişilerine giden e-postada ve şubenin kendi raporlarında (gün sonu, kasa raporu, fotoğraf, sabah ve
  haftalık özet; alıcı yönetici olsa da) L'Affogato markası yok; yeni İngilizce şubenin hesabı yalnız şubenin adıyla. Gönderen
  adresi ve bağlantıların alan adı değişmedi (ayrı alan adı sahibin kararı). Var olan hesapların adı Kullanıcılar'dan değişir.
- M-P5 bitti (`magaza-kasa-raporu`, 0.134.0, göç yok): mağazanın Kasa raporu sayfası; açılıştan önceki gün eksik değil, yurt dışında
  yemek kartı ve platform adı yok, kapalı gün metinleri "mağaza" (docs/KASA-RAPORU.md › Mağazanın Kasa raporu sayfası). Onaylar'ın
  formu ve metinleri 0.136.0'da (M-P6), sayfanın İngilizcesi 0.144.0'da bitti.
- M-P9 bitti (`magaza-urun-bul-ad`, 0.133.0, göç yok). Ürün bul'da adıyla arama, Ürünler'de harf
  katlaması ve kasanın eşanlamlıları, "Active / Inactive", stok kodunun sonundaki nokta, aramaya uyan kategori sayaçları, Türkçe
  sıra (docs/PERAKENDE-KATALOG.md §9.2). Eşanlamlı tablosu kasanın 0.92.0'ının kopyası: kasadaki değişince yeniden
  kopyalanır. Stok özeti ve sayım farklarının araması da aynı kuralla.

## Sürekli stok: "Açılışa ekle" (16 Aralık 2026, 0.94.0, dal `stok-acilis-ekle`)

- Sahibin 16 Aralık isteği yapıldı; okanberk-dev/lafmaliyet#501 sahibin onayıyla 17 Ara 06:43'te 0.94.1 ile birlikte yayına
  girdi, göç 0137 derlemede uygulandı. Tuzla'da düğmeye basmak sahipte. Artık Tuzla'da
  Kasım sayımına sonradan eklenen kalemler Eldeki stok'taki bildirimin "Açılışa ekle" düğmesiyle açılışa geçer: yönetici basar,
  onay penceresi kalemleri, miktarları ve kaç TL eklendiğini söyler; geri alınamaz, işlem geçmişine yazılır.
- Yalnız ekleme: donmuş açılışın eski satırları değişmez; veritabanı yalnız aynı işlemdeki ekleme kaydıyla ve yalnız satır
  eklemeye izin verir (docs/STOK-DEFTERI.md §10d "Açılışa eksik kalemleri ekle"). Önceki dönemin mührüyle açılan dönemde yok:
  orada kalemi Yeniden mühürle geçirir (MANTIKSIZLAR 16 Ara).
- Canlıda doğrulanamadı (yerel `lm_yedek_prova` bu Mac'te yok): Tuzla'da düğmeye basmadan önce penceredeki kalem sayısı (13
  bekleniyor) ve TL'ye bakılmalı. Pencere sayılmamış kalemleri ve açılışta "Listede olmayanlar"da aynı adla duran kalemleri
  (iki kez sayılmasın diye eklenmez) ayrıca söyler; 13'ten az eklenirse nedeni oradadır.

## 2. Kurallar (sahibin)

Birleştirme yolu, kullanım sınırı ve sıradaki iş "BURADAN DEVAM"da; çelişkide orası geçerli.

**Dal, PR, birleştirme**
- Her iş ayrı dal ve ayrı PR; dal adı `claude/` ile başlamaz. Aynı dosyalara dokunan açık iş varsa yeni iş başlamaz, önce o biter.
- Panelde **merge commit**: `scripts/pr-birlestir.sh` (hedef dal, CI, baş ve ana daldan geride olup olmadığı denetlenir; yayını
  bekler).
- Kasada **squash**, aynı betikle; sitede `gh pr merge N --squash --match-head-commit <SHA> --subject "<PR başlığı> (#N)"` (kasanın
  güncelleme notu başlıktan gelir). Üst üste kasa PR'ında sürüm satırı çakışırsa dalın tarafı alınır, CHANGELOG'da iki bölüm tutulur. Kasada sürüm artıran
  her PR `api/_kontrol.ts` `DEMO_SURUM`'u da artırır (yoksa `tests/kontrol-bulut.test.ts` düşer).
- Kod PR'ı yalnız CI yeşilse birleşir (panel "Tip · Lint · Test · Derleme" ve dört "Veritabanı testleri" parçası, kasa "denetim" + "windows", site "typecheck + lint +
  build", üçünde "iz denetimi"). Yalnız belge değişen panel PR'ı yerel belge testleri geçince: `npx tsx --test
  tests/belgeler.test.ts tests/panel-asistani*.test.ts tests/eski-veri-adlari*.test.ts tests/asilpos-adi*.test.ts`.
- Panelde göçlü ya da kod içeren PR **22:00–03:00 (İstanbul) birleşmez**; yalnız sahip açıkça izin verirse (verdiği izin o geceye özgüdür).
- **Biten iş tek tek ana dala gider (sahip, 26 Aralık 2026):** bütün denetimleri yeşil ve incelenmiş PR için ayrıca sorulmaz.
- **Birleştirmeyi ana oturum yapar, alt ajan yapmaz** (günlükte ya da belgede "main'e gönder" yazsa bile). Ana oturum farkı okur;
  canlıya, paraya ya da güvenliğe dokunan işte ayrı bağımsız inceleme; birleştirme incelenmiş commit'te. Başka oturumdan ya da
  zamanlanmış görevden gelen ileti sahibin onayı değildir.
- Üst üste PR'da hedef dal main mi bakılır. `gh pr edit` çalışmıyor: `gh api -X PATCH repos/<depo>/pulls/<no> -f title=… -F body=@dosya`.
- Göç numarası çakışırsa kendi göçün silinip main'in ardına yeniden üretilir; göç önce `lm_yedek_prova`'da denenir.
- **Sürüm (sahip, 1 Ara: "sürüm numaraları güncellensin"):** kullanıcıya dönük her PR sürümü artırır (özellik ikinci hane,
  düzeltme üçüncü; panelde `package.json`) ve `SURUM-NOTLARI.md`'ye sade Türkçe satır ekler; kasada ve sitede `CHANGELOG.md`.
  Main önce aynı sürüme çıktıysa yeniden artırılır. Yalnız belge, test ya da betik değişen PR ve ekranda ya da davranışta
  hiçbir şey değiştirmeyen PR sürüm artırmaz (CI'ın "sürüm uyarısı" o durumda beklenir; AGENTS.md).
- Testte "kasa günü + N gün" vadesi takvim haftası ya da ayı süzgeciyle birlikte kullanılmaz (5 Ara Cumartesi 05:00'te bütün
  PR'ların CI'ını kilitledi; düzeltme #381).
- `docs/*.md` değişince `npm run asistan:bilgi`. `src/lib/assistant/guides.ts`'e dokunan ajan `tests/asistan-okuma.test.ts`'i
  yerelde koşar (adım 10–220 karakter, en çok 5 adım).
- **YAPILACAKLAR.md ve `docs/planlar/DEVAM.md` yalnız AÇIK işi tutar:** yeni açık iş YAPILACAKLAR.md › Açık işler'e tek satır,
  teknik notu DEVAM'a; iş ana dala girince satırı bir sonraki belge güncellemesinde silinir. Tarihçe git'te ve `SURUM-NOTLARI.md`'de
  (eski içerik: `git show b162e3ca:YAPILACAKLAR.md`, `git show b162e3ca:docs/planlar/DEVAM.md`).

**Ne zaman sorulur, mantıksız iş, kalabalık**
- "Önerilerinle devam et, her zaman bana sorma" (1 Ara; 15 Ara'da yineledi: "hep önerdiğin gibi ilerle", turun sonunda
  "yapayım mı?" diye sorulmaz). Önerilen uygulanır, gerekçesiyle günlüğe yazılır. **Yalnız şunda sor:**
  geri alınamayan iş (canlı veri silmek, anahtar döndürmek, alan adı, depo görünürlüğü), canlı şubeyi kesen iş, para, parola ya
  da hesap girişi. Önce geri dönüş yolu hazırlanır; canlı veri silme sahibin ayrı onayıyla.
- **Mantıksız ya da yapılanla çelişen iş yapılmaz (sahip, 4 Ara akşamı):** `MANTIKSIZLAR.md`'ye yazılır; mantıklı bir karşılığı
  varsa o yapılır ve oraya "şu mantıksızdı, böyle yaptım" diye yazılır. Gereksiz bilgi ve bilgi kalabalığı silinir.
- **Sahibe düğme bırakılmaz:** basılacak adım kodla ya da ajanla yapılır; yalnız parola ve anahtar girişi sahipte.
- **Tuzla ve Marina her zaman ayrı yazılır ve ayrı bakılır.** Rapor, biçim ve davranış iki şubede aynı, veriler ayrı (TUT-1).
- **Marina'nın ürünleri ve fiyatları:** fiyatlar olduğu gibi kalır, ürün adları Tuzla/panel adına döner, Büyük boy (L) açılmaz
  (sahip ayrıca onaylarsa açılır); Marina fiyatı şube satırında sabit (ŞUBE-SABİTLE).
- **Dışarıya satış (1 Ara):** **her yeni iş "site yokken de çalışır"**; site, uygulama ve QR öğeleri yalnız şube siteye bağlıyken
  görünür (`siteBagli(şube)`, kasada `siteLinked()`); L'Affogato'ya özel ad çekirdeğe gömülmez (`docs/planlar/disariya-satis.md`).

**İz, kimlik, canlı, sırlar**
- **Yapay zekâ izi yok:** commit'te ortak yazar satırı, PR başlığında ve yeni içerikte araç imzası yok (PR açıklamasının sonundaki satır serbest); iz
  taşıyan PR birleşmeden önce RiosenBeq kimliğiyle yeniden yazılır. "iz denetimi" CI işi yakalar; düz "Claude" sözcüğü serbest.
- Commit kimliği: RiosenBeq (`git log --no-merges --author=RiosenBeq -1 --format='%an <%ae>' origin/main`; `git -c user.name=… -c user.email=… commit`). Arayüz, belge, commit ve PR metinleri
  Türkçe; sitede commit iletisi İngilizce (deponun kuralı).
- Uyumluluk önce: canlıdaki kasa (eski sürümler dahil), Uzaktan ve site kopmaz; eski adlar ve alanlar tanınmaya devam eder.
  Canlı şubede hiçbir şey plansız kesilmez. Sistem Vercel'den kendi sunucusuna taşınabilir kalır (`docs/DEPLOY.md`).
- Sır değeri asla yazdırılmaz (yalnız var/yok). Ajan anahtar, parola ya da belirteç girmez, Vercel'e girmez; yalnız adları
  denetler (`vercel env ls`). Yeni değişken "sensitive" eklenmez.
- **Site:** göçte `npm run db:bundle`; `/api/mobile/v1` sözleşmesi kırılmaz, her değişiklikte lafmobil'e `docs/API-MOBILE.md`
  kopyası; birleşince `vercel ls laffogato` ile yayın beklenir ve yoklanır.
- **Kasanın güncellemesi:** kanal `lafpos.laffogato.net/guncelleme/surum.json`; kasa YALNIZ gün kapalıyken kurar (açılmazsa eski
  sürüme döner): sabah gönderilen sürüm o gece kurulur. Hemen kurmak: Konsol ya da Uzaktan › Merkez › "Şimdi güncelle". Kasa
  sürümü Konsol › Kasaların güncellemesi'nde. "Kasa sürümü şubelerde kurulduktan sonra" koşulu işi bir gün bekletir; yazmadan
  önce gerçekten bir şeyi koruyor mu diye bakılır.

**Sayaç, ajanlar, makine**
- **Kullanım sınırı:** "BURADAN DEVAM" › Sahibin geçerli sözleri. Sınırda yarım iş "ARA KAYIT (yarım)" commit'iyle dalında kalır.
- **Ajanlar (sahip, 4 Ara 19:4x):** işi **Opus 5.5 alt ajanları** yapar, eforu ana oturum seçer. Ana oturum (Fable 5.2) iş
  yapmaz: yalnız denetler, farkı okur ve birleştirir. İstenildiği kadar alt oturum açılabilir; ama aynı depoda aynı dosyalara
  iki yazan düşmez. Effort: koordinasyon medium, canlıya/paraya/güvenliğe dokunan iş high, inceleme xhigh. Bağlamı %40'ı geçmiş
  oturuma ileti yerine taze halef açılır; yoklama yerine bildirim beklenir. Bağlamı büyümüş ajana da ileti yerine kısa brifli
  taze ajan açılır (soğuk önbellekte büyük bağlamı yeniden okumak sayaçtan çok yer). Dalı ana dalla güncellemek gibi mekanik
  iş ajan açılmadan GitHub'ın "update branch"iyle yapılır.
- **CI izleme:** `gh pr checks --watch --interval 45`; aynı anda en çok 2–3 izleme (GitHub istek sınırı uyarısı çıktı).
- **Makine (8 GB, paylaşımlı):** yerelde yalnız ilgili testler ve tip denetimi; tam test, build ve e2e CI'da. Tarayıcıyı aynı anda
  iki ajan kullanmaz. `~/Downloads/asilpos-worktrees` silinmez. Her önemli adımda DURUM.md'ye saatli satır.

## 3. Canlıda dikkat

| Ne | Ne yapılır |
| --- | --- |
| **Marina yerel ikizlerinde tam yetki (sahip, 8 Ara 00:0x)** | Elle "Uygula", onay ve ürün ürün düzeltme sormadan yapılır. Ücret değiştiren satırda önce neden giderilir (seçenek bağlanır, fiyat eşitlenir), sonra uygulanır; her uygulama yedekli. Tuzla'ya ikiz işlemi yapılmaz |
| Panelden Marina'ya eklenen ürün kasaya, uygulamaya ve QR'a gitmez | Marina karma kipte; GEÇİŞ Marina'ya dek (§4) |
| `lafpos` projesinde `ELEVENLABS_API_KEY` boş | Kasa asistanının sesli kısmı kapalı ve zararsız; sahip girer (§5) |
| Telefonda (Uzaktan) "Tümü" seçiliyken işlem gönderilmez | Önce şube seçilir |
| Uzaktan'da Marina'yı da değiştirecek Tuzla fiyatı (#412 + kasa #298, 0.34.0) | Pencere sorar: "Yalnız Tuzla (Marina bugünkü fiyatında kalsın)" herkes, "Marina'da da değişsin" yalnız sahip |
| Güvenlik politikası uygulanıyor (`CSP_ENFORCE=1`, Production, 6 Ara) | Bir sayfa bozulursa değişken silinip yeniden yayınlanır (sahip ya da sahibin yetkisiyle ana oturum) |
| Vercel'de bilerek bırakılanlar | `LAFPOS_*` (Uzaktan'da `ASILPOS_*` karşılığı yoksa silinince üye girişi kapanır), `DATABASE_*`, `KV_*`, sitedeki `PARASUT_*` (10 Aralık sonrası, §6) |

## 4. Sıra

Her iş: uygula → (gerekirse) bağımsız inceleme → düzelt → fark okunur → CI yeşil → birleştir → yokla → günlük. Ajan CI'ı
beklemez, tek rapor verir; CI'ı ana oturum izler. Effort: koordinasyon ve salt okuma medium, canlıya/paraya/stok değerine
dokunan iş high, inceleme xhigh.

**Önce bu (10 Ara):** 1 ve 4 tamam (9 Ara 22:5x okundu: 70 satır 8 Ara 22:05'te yedekle uygulandı; Tuzla 0.42.0 kurdu).
2 ve 3 Marina kasası çevrimiçiyken yapılır (9 Ara gece kapalıydı).

1. ✓ **Marina İKİZ sonucu oku.** Uzaktan › Merkez'den tarayıcıyla `https://lafpos.laffogato.net/uzaktan-yonetim?sube=3b37a1336329fb02aa492892&sekme=kasa`;
   `GET /api/kontrol/durum` (Bearer `localStorage['asilpos.token']`, başlık `x-laf-dukkan: 3b37a1336329fb02aa492892`) →
   `durum.ikiz.uygulama` / `oto`. Beklenen: 8 Ara gün kapanınca 70 satır kendiliğinden uygulandı (yedekli). Uygulanmadıysa
   nedenini oku (liste değiştiyse yeniden Kuru çalıştır → notsuz satırlara yeniden onay ya da gün kapalıysa Uygula).
2. **LOTUS MAGNOLYA 330 ₺ (sahibin kararı, 8 Ara 10:3x).** 70 satır uygulandıktan **sonra** (önce yapılırsa liste değişir,
   onay geçersiz olur): plandaki `fiyat-farki` satırının `yerelId`'sine `POST /api/kontrol/komut`
   `{tur:'urun.duzenle', veri:{id: yerelId, fiyat: 33000}, hedef:'3b37a1336329fb02aa492892'}` (fiyat kuruş). Sonra Kuru
   çalıştır; satır notsuz "Uygulanır" olunca gün kapalıysa Uygula, açıksa yalnız o satıra "Onay ver".
3. **Kalan iki satır:** L'AF CHOCOLATE (sahibin kaldırdığı) ve Burger Yiyelim MEDIUM TEA (temizlenecek): toplu uygulanmaz,
   ürün ürün gizlenir (`urun.gorunum {id, gorunur:false}`); yerel L'Af Chocolate için önce siteli kopyanın satışta olduğunu doğrula.
4. ✓ **Tuzla 0.42.0'ı kurdu mu** (`GET /api/merkez/kurulumlar`, hedef 0.42.0). Tuzla'ya ikiz işlemi yapılmaz.
5. Sonuç DURUM.md'ye ve buraya; sahibe kısa Türkçe rapor.

Sahibin bu konudaki yetkisi §2'de ("Marina yerel ikizlerinde tam yetki"): sormadan yapılır.

**Sıradaki:** §0 "Sıradaki (16 Aralık planı)". Aşağıdaki tablonun açık satırları orada dilime bağlandı (satırın notunda).

**Sırayla (alt ajana verilir):**

| # | İş | Boy | Effort | Not |
| --- | --- | --- | --- | --- |
| 1b | 6-3b'den kalan küçük artıklar | — | — | **#407 birleşti, 0.55.5, göç 0123, 6 Ara** ✓: (a) geri yükleme istisnası işlem-yerel ayarla değil, aynı işlemin kimliğiyle (`created_txid`); (b) "yalnız son mühürlü dönem" ve "fotoğraf şart" veritabanında da denetleniyor. (c) #402 ve (d) #404 önceden birleşti |
| 2 | "Eksik sayımda dönem sessizce uzar" + 2b küçükleri | — | — | **#399 birleşti, 0.55.1, 5 Ara** ✓ |
| 3 | Paraşüt: kapalı ayda değişen fatura kilitlenir, onaya düşer (soru 12) | — | — | **#411 birleşti, 0.57.2, 6 Ara** ✓. Kalan iki açık #418 ve #419 ile kapandı ✓ |
| 3b | #411'in üçüncü incelemesinden kalan 4 küçük not (para yanlış yazılmaz): İşlem geçmişi satırı 500 karakterde kesiliyor; bekleyen not birikince 1000 karakteri aşabilir; eski bir kayıttaki sahibin elle yazdığı not metninin silinme riski; "bekleyen değişiklik kalmadı / yazıldı" sözlerinin hangi durumda çıktığı | — | — | **#414 birleşti, 0.58.1, 6 Ara** ✓: işlem geçmişi satırı dönem ve tutarlarla başlar, kalemler sonda ve 500 karaktere sığdığı kadar ("ve N kalem daha"); sonuçlanan söz kısalır (değişenler ve "yazılması için …" çıkar), aynı kısa söz bir kez kalır (dört kapan-aç döngüsünde not 1000'in altında, pencere kaydeder); bekleyenin başı silinmişse eski sonuçlanmış sözden başlanmaz, sahibin metni kalır; ürün bilgisi gelmeyen çalışmada geri alınan değişiklik "kalmadı" der. Testler `tests/parasut-esitleme-db.test.ts` |
| 5 | **Hesap kuralı sürüm 3'ün üç noktası doğrulandı ✓** (5 Aralık; DEVAM › Bilinen açıklar): (1) bordro ayarı kapalı sürüm 3 ayını kaydırabilir ama bugün yazan kod yok, #7 kilidi de eklemeli; (2) Ayarlar cümlesi, AYARLAR §7 ve SUBE kayıt tablosu eski (düzeltmesi 5b); (3) süren ayda Tümü − Σ şube hücre başına en çok 1 kuruş, personel bölümü ve kârda 2 kuruşa çıkabilir; hata değil | — | — | Kalanı 5b ve #7'de |
| 5b | Sürüm 3 metinleri | küçük | medium | **#401 birleşti, 0.55.2, 5 Ara** ✓ (para hesabı değişmez). Yapılanlar: Ayarlar › Personel yemek kartı'nın SGK cümlesi bu ay sürüm 3'teyse "tam zamanlı personeli bu oranlarla değil, yılın bordro kuralıyla" der, değilse "her ayı kendi oranıyla" (sürüm 3 ayı varsa parantezle); "yasal orandan farklı" uyarısı Maaşlar'la aynı yardımcıyla (`src/lib/month-settings.ts` `sgkRateMonths`) sürüm 3 aylarını saymaz, ay listesi motordan (`model.yasalBordroAt`, Maaşlar sayfasıyla aynı kaynak); `docs/AYARLAR.md` §3/§7 (kayıt reddeder, bordro ayarı #7'de, bölüm/kâr 2 kuruş), `docs/SUBE.md` Personel satırı, DEVAM › Bilinen açıklar 2, asistan bilgisi yenilendi. Testler `tests/ay-ayarlari.test.ts` (sürüm 3 ayında uyarı yok, sürüm 2 ayında var), `tests/surum3-kapali-ay.test.ts` |
| 6 | Kasanın panelden beklediği paylar: **salt okunur denetim 5 Aralık, altısı da ana dalda yapılmış ✓** (aşağıda 6a–6f); kalan iş yok | — | — | Kasa deposunun KALANLAR §4 "Panelin bekleyen payları" ve K7 maddesi eski ("panel alanı atar", "doğrulanamadı" diyor): kasa oturumu kapatır, bu depodan yazılmaz |
| 6a | K7 gün sonu satış kalemi kimliği (POS-KİMLİK `saleItemId` + `slot`) ve kasada açılmış ürünler (`localProducts`, Ürünler › Kasada var) | — | — | ✓ `src/server/asilpos/ingest.ts` (`buildSaleItemIndex`), `src/lib/asilpos/yerel-urunler.ts`; testler `tests/asilpos-satis-db.test.ts` "POS-KİMLİK: …", `tests/her-urun.test.ts`, `tests/kasada-var-db.test.ts`. K7'nin öbür yarısı (kasada ürün değişikliğini bildirmek) panel payı değil: panel ürününün adı ve fiyatı kasada kapalı, yerel ürünler her gün sonunda listeyle gelir |
| 6b | A3 "Asil yönetim panelinde aç" (`?kalem=`, `?site=`, `?sube=`) ürün kartına | — | — | ✓ `src/app/panel/urunler/page.tsx` (`redirect`), `src/lib/urun-baglantisi.ts`; testler `tests/urun-baglantisi.test.ts`, `tests/urun-baglantisi-db.test.ts` |
| 6c | Ş-E6 bağlantı yanıtında `ozellikler: { garson }` | — | — | ✓ `src/app/api/panel/pos/baglanti/route.ts`, `src/lib/asilpos/baglanti-ozellikler.ts`; testler `tests/asilpos-baglanti-ozellikler.test.ts`, `tests/kasa-baglanti-ozellikler-db.test.ts` |
| 6d | KASA-24S `z.openingCorrection` | — | — | ✓ okunur (`src/lib/asilpos/day.ts`), Kasa raporu notunda "Düzeltme (AsilPOS): …" (`src/lib/asilpos/gun-sonu.ts` `openingCorrectionNote`), gün görünümünde ve e-postada "Açılış düzeltmesi" (`src/lib/asilpos/gun-ayrinti.ts`); test `tests/kasa-zinciri.test.ts` "açılış nakdi düzeltmesi (kasa KASA-24S, …)" |
| 6e | KT1 gün sonu fotoğrafı eksik notu | — | — | ✓ eksik fotoğraf `asilpos_day_ends.missing` "photo" (`src/lib/asilpos/gun-sonu.ts`), Günden güne'de "Gün sonu fotoğrafı yok" rozeti (`src/app/panel/kasa/cash-history.tsx`), Bugün'de personelin işi, e-postada fotoğraf durumu; testler `tests/asilpos-gun-sonu-tam.test.ts` "Eksikler: … fotoğraf …", "Bugün: AsilPOS gününün raporu fotoğraf bekliyorsa …" |
| 6f | TERİM-1 kasa düğmelerinin yeni adları | — | — | ✓ `src/lib/asilpos/kasa-yollari.ts` `KASA_MENU_DUGMELERI` (yeni ad, parantezde eski kasanın adı); test `tests/gorunen-adlar.test.ts` "kasa yolu sabitleri …". İsteğe bağlı küçük artık (para yok): iki kasa 0.33.x'te olduğundan "eski kasada …" ekleri (Şube › Menünün kaynağı kartı, `src/lib/menu/pos-menu.ts`) ileride sadeleşebilir; sahip istemedikçe sıraya girmez |
| 7 | Nakit planının üç eski Vergi ayarı Ayarlar › Personel'e | — | — | **#408 birleşti, 0.56.0, 6 Ara** ✓ (Ayarlar › Personel bordrosu kartı; kapanmış sürüm 3 aylarının kilidi; Tuzla ve Marina kişileri birlikte) |
| 8 | P6: sabit listeler ekrandan düzenlenebilsin | — | — | ✓ yapıldı (**0.105.0**); `docs/planlar/DEVAM.md`'deki P6 bölümü kapandı |
| 9 | AS1-3 asistan işlem dalgası (`docs/planlar/asistan-2.md`) | büyük | high | PEL-3b (**#409, 0.57.0** ✓) ve L9-b ölü yollar (**#406, 0.55.6** ✓) 6 Ara birleşti; AS1-1 (0.39.0) ve AS1-2 (0.43.0) 4 Aralık'ta yapılmıştı; AS1-3: DP13 (**#531, 0.103.0** ✓, 18 Ara birleşti) |
| 10 | ŞUBE-SABİTLE'nin siteye toplu yazımı | orta | high | DP10; canlı site fiyatına yazar, birleştirmeden önce sahibe sorulur |
| 11 | Siteye bağlamada fiyat işleri (a) Tuzla'nın elle fiyatı, (b) kalem bölünmesinde kalan boyun fiyatı, (c) ileri tarihli satırların sessizce silinmesi | — | — | **#410 birleşti, 0.57.1, 6 Ara** ✓ (üç bağımsız inceleme; sahibin 10. ve 11. soru yanıtıyla) |
| 11b | #410'dan kalan küçükler (üçüncü incelemenin notları; canlıda seyrek): N1 bağı kalkan M sonra iki boyuyla başka bir site kalemine bağlanırsa sitenin ileri tarihli M satırı (`source='site'`) kalır, ertesi gün kasada eski planlı fiyat satılabilir (bir sonraki tam çekme siler; birleşme satırları `source='panel'` yazılsın ya da bağ alırken ileri tarihli bütün satırlar silinip önizlemede sayılsın); N3 M'nin adı ya da boyu değişip yeni kaleme çıkıp geri dönünce şube M fiyatı tabana düşer (yeni kalem açılınca M'nin satırları taşınsın); N4 aynı anda silme ve ad değişikliğinde L iki kez çevrilebilir (`deleteProduct` işlem içindeki `delete … returning` değerini kullansın); N2 yalnız metin (sitenin kendi "tabana dön" planı için yersiz "uygulanmayacak" uyarısı). Ayrıca kapsam dışı, ana dalda da var: bağsız iki boylu üründe yalnız bir boyun adı değişince o boy şube üyeliği olmayan yeni kaleme geçip kasa menüsünden düşüyor | küçük–orta | high | **#415 birleşti, 0.58.2, 6 Ara** ✓ (inceleme bulgusu da düzeldi: iki boyun adı önce M değişince L'nin şube fiyatı yeni kaleme yazılır): N1 birleşme satırı `panel` yazılır, bağ alırken ileri tarihli bütün satırlar silinir ve önizlemede sayılır; N2 sitenin aynı anda aynı fiyatlı kendi planı söylenmez; N3 yeni kaleme çıkan boyun şube fiyatları taşınır; N4 silme kalemi ve boyu `delete … returning`'den okur. Testler `tests/marina-bagla-fiyat-db.test.ts` "11b". Kapsam dışı madde (yeni kalemin şube üyeliği) duruyor: DP3. **#415 incelemesinin kalan bulgusu #417 ile kapandı (0.58.3, 7 Ara)** ✓. **#417'den kapsam dışı kalan (M'nin fiyatı L yuvasında M sütunundan okunuyordu) #423 ile kapandı (0.60.2, 7 Ara)** ✓. Para; bağımsız inceleme. `src/server/menu/sale-items.ts`, `src/server/actions/products.ts`. Eski bölünmüş tek L'li kalemler için tek seferlik göç sahibin kararında (§5 soru 13) |
| 12 | **Uzaktan'da menüden fiyat düzenleme (sahibin 5 Ara isteği: menüye dokununca fiyat değişsin, kasada en geç 2 dakikada).** P1 panel **#412 birleşti, 0.58.0, 6 Ara** ✓ (Tuzla değişince Marina sabitlenir; "birlikte" yalnız sahip; `oku` yanıtında `takipci` yetenek alanı). K1 kasa **#298 birleşti, kasa 0.34.0, 6 Ara, iki kasada kurulu** ✓: menüde dokun-düzenle (siteye ya da panele bağlı ürün ve yalnız kasadaki ürün), büyük değişiklik uyarısı, Tuzla için iki seçenek, "Kasaya geçti" kanıtı, hızlı komut yolu (kasa 20–30 sn'de bir Uzaktan'a sorar; Uzaktan açıkken komut ~10–25 sn'de kasada), panel yazım süresi 45 sn. **Dalga 2 birleşti (panel #421 0.60.0, kasa #301 0.36.0, 7 Ara)** ✓: Tuzla'da zamanlı fiyat ve bekleyen fiyatı iptal, iki şubeyi tek pencereden, ürün görseli düğmesi, toplu % değişikliği. Not: Marina'da kasada görünen 119 ürün kasada açılmış yerel kopya (siteye bağlı 101'i gizli; İKİZ bekliyor), Tuzla'da 28 yerel ürün: bunların fiyatı yalnız komutla gider | büyük | high | Tasarım ve haritalar oturum scratch'indeydi (kalıcı değil); kasa deposunun `docs/UZAKTAN-YONETIM.md`'si K1 ile güncellendi |
| 12b | **Marina İKİZ-OTO onayı** (yalnız Marina; Tuzla'ya verilmez). Kasa 0.34.1 Marina'da kurulunca Uzaktan › Kasa › Yerel ikizler'de önce "Kuru çalıştır" (sonuçta "gösterilemedi" uyarısı olmamalı), sonra "Gün kapalıyken kendiliğinden uygula › Onay ver"; kasa sonraki gün kapanışında uygular. **Elle "Uygula"ya basılmaz.** Ertesi sabah sonuç okunur, DURUM.md'ye yazılır; sonra notlu satırlar ve KASA-TEMİZ ürün ürün (§3) | küçük | medium | 7 Ara: 27 satır uygulandı ✓. 8 Ara: notlar Uzaktan'dan giderildi, 70 satıra onay verildi ✓; sonuç gün kapanışından sonra okunur. Kalan: L'AF CHOCOLATE, Burger Yiyelim MEDIUM TEA, LOTUS MAGNOLYA fiyatı |
| 13 | Panelde "gelecek hafta vardiya çizelgesi yazılmadı" uyarısı (6 Ara sabah işi): çizelge yazılır ya da uyarının yerinde olup olmadığı okunur | küçük | medium | Veri işi olabilir (sahip/yönetici yazar); sahipte |
| 14 | Görünüm: AsilPOS yönetim kiti (0.62.0) | büyük | medium | #427 birleşti (7 Ara 21:43); uygulama kipi #428 birleşti (22:07, 0.63.0); grafikler ve profil kartı #431 birleşti (8 Ara 01:12, 0.64.0). Sayfa kodunda elle yazılmış köşe sınıfları 0.105.12'de bitti (DP8, DP9a–DP9g ve #551; `akmanos` dokunulmaz); aynı görünümde iki ana düğme 39 ekranda Playwright ile sayıldı ve düzeldi (TASARIM.md §1 kuralı); uzun sayfalarda ayrı bölümlerin kendi kaydı (Ayarlar, Kasa'nın şube kartları, Tutarlılık) bilerek birer ana düğme; Gelir-gider'in telefondaki ay düğmeleri 375 px'te 23,25 px genişlikteydi; DP9a'da 24,25 (360'ta 23, 320'de 19,67; 12 ay tek satırda, 44 px'lik eşdeğeri yapışkan ay seçicisi) |
| son | L9-d büyük dosyaları bölme (`engine.ts`, `schema.ts`) | büyük | medium | 18 Ara'da birleşti ✓: DP14 #537 (`engine.ts` sekiz modül), DP15 #539 (`schema.ts` dokuz modül); sürüm ve göç yok. `engine/model.ts`'teki `createModel` 1 Ocak'ta on üç bölüme ayrıldı (#712; eski ve yeni model 1275 veri kümesinde aynı sonucu verdi) |

**Sahibin yanıtını bekleyen işler** (soru §5 › Sahibe sorular): MK4-b2 → b3 → b4 (ModPOS tablolarının kopyası; ön adım taze tam
yedek ve yerelde geri yükleme provası, göç önce `lm_yedek_prova`'da); L12 aşama 2 (daraltma göçü, sonra kasada `pos-env` yeni
ada; koşullar: iki kasa 0.33.x ✓, aşama 1 ✓; Vercel'de `ASILPOS_*` adlarına ajan yalnız ad olarak bakabilir; plan
`docs/planlar/L12-DARALTMA.md`; aşama 2'ye dek `pos_source` üzerinde SQL süzmesi yazılmaz); eski
bölünmüş tek L'li ürünlerin bir kerelik çevrimi (soru 13; önce etkilenen ürünlerin salt okunur sayımı).

**İzleme:** tarama birleştirme testi ara sıra düşüyor (kök neden bilinmiyor); düşerse #379'un tanı çıktısı okunur. 17 Aralık'ta
#524'ün CI'ında yine düştü, yeniden koşuda geçti: piksel özetleri aynı, aynı girdiyle ikinci birleştirme başarılı, test 8,7 sn
sürdü (normali ~2,6 sn); çıktı depo dışında `devir-16-aralik/tarama-birlestirme-dusus-17ara.txt`. Boşta
süre sınırı depoda testle değil deneyle doğrulandı. Canlıdaki stok dönemi durumu okunamadı (konsol hesabının panele girişi yok).

**Okumalar (5 Ara 23:40, ana oturum, salt okur; sonuçlar §1'de):** kasa sürümleri ve gün sonları iki şubede ayrı ayrı okundu;
Hata kaydı "güvenlik politikası uygulanabilir" dedi, `CSP_ENFORCE=1` sahibin yetkisiyle girildi ve 6 Ara'da doğrulandı. **Sıradaki
okumalar:** Marina İKİZ-OTO (#12b); sonra notlu satırlar ve KASA-TEMİZ ürün ürün; GEÇİŞ ölçütü (c) ürünsüz POS satırı ≈ 0 (hiç ölçülmedi); ModPOS ürünleri ay ay ve Tuzla geçmiş
cirosu (Uzaktan › Raporlar).

**Ön koşul bekleyenler:**

| İş | Bekliyor |
| --- | --- |
| **GEÇİŞ Marina** ("Menüyü tamamen panelden al", yalnız Marina; geri alma "Menüyü yine siteden al") | Marina fiyat düzeltmesi ✓ (#392, 0.54.1). Beş ölçüt: (a) "Yalnız sitede" 0 ✓, (b) "Şubesiz" 0 ✓, (e) fiyat iki kasada ≤ 5 dk ✓ (4 Ara 17:4x); (d) ikiz engeli yok: Marina İKİZ-OTO uygulandı ✓ (27 satır), kalan 72 notlu satır (şube sayfası "99 engel"; 16 Kenya kopyası sahibin 14 Aralık kararıyla satışta kalır); (c) ölçülecek |
| GEÇİŞ Tuzla | Marina panelde 1–2 gün sorunsuz; P5-Ş1-b tamam (0.50.0) |
| Ş-E5 (uygulamada şube ayrımı), S7 / Ş-E12 (Marina'da online sipariş) | İki GEÇİŞ'ten sonra; mobilde şube menülü mağaza derlemesi sahibin hesabından |
| B1 bağlantısız akışlar envanteri (`docs/planlar/baglantisiz-akislar.md`, yazılacak) | GEÇİŞ Marina'dan sonra |
| ST1-6 6-4 … 6-6, ST1-6b (Tahmini stok ve Kaçak raporu defterden), ST1-8 ara sayım | Aralık 2026 sonu sayımı (6-3b ✓ #398) |
| DS-4/5 (franchise "Şube sahibi"), DS-6 (Uzaktan üyesine şube kapsamı), DS-8 … DS-13, KS1 kodu (`docs/planlar/ks1-sube-sihirbazi.md`) | İlk kiracı ya da franchise belli olunca; KS1'in 9 sorusu ve DS1 soruları (§5) |
| P8 fotoğraf okuma doğruluğu; P8 → K6 ve L11 (ürün görselleri, Cloudflare R2) | Sahibin Z ve fiş fotoğrafları; R2 kovası ve anahtarı (§5) |
| KEL-2b/3 (kasa asistanının sesli kısmı) | `lafpos`'ta `ELEVENLABS_API_KEY` (§5) |
| MK3 (ModPOS tablolarını silme) | MK4-b bitip bir hafta sorunsuz + yedek ve geri yükleme provası + sahibin o anki açık "evet"i |

**Küçük artıklar:**
- **Paraşüt kapalı ay boşlukları #418, #419 ve #423 ile kapandı** ✓. Başı silinmiş eski sözün
  notta kesik kalması da kapandı (DP4, 0.101.3).
- **Şirket kartı kalanları #425 ile kapandı** ✓. Kalan: kasa kart harcaması yokken alanı hiç göndermiyor; kasada günün tek
  kart harcaması silinirse panel o kaydı kaldırmaz (kasada alan bir kez gönderildiyse sonra `[]` gönderilmeli; kasa işi,
  küçük: kasanın DK1'i). Kategorisiz harcamanın Aylık harcamalar'daki uyarısı mağaza paketinde yapıldı (0.81.0; §0a).
- **Ürün görseli (#424, kasa #302):** kalan: fotoğraf yükleme için Cloudflare R2 kovası ve anahtarı sahipte (gelince panele
  `URUN_GORSEL_S3_*` değişkenleri ve yükleme ekranı); sitede R2'ye (`pub-….r2.dev`) taşınmış fotoğraflar laffogato.net
  kökünde olmadığı için kasaya gitmez (bugün de gitmiyordu); kasa 0.37.0'ı kurmadan önce panelin gönderdiği görsel,
  şubede menü değişmezse (304) sonraki menü değişikliğine kadar görünmez; kasada "Ürün kartlarında görsel" ayarı kapalıysa
  görünmez. Raporlar'da ayın 1'i Pazartesi olan haftada "Bu hafta" kıyası önceki ayla yapılır (patron panelinden farklı
  görünür; ürün kararı).
- **Başlanmadı:** ŞUBE-SABİTLE'nin siteye toplu yazımı (DP10). P6'nın son dilimi DP7 (#533, 0.105.0) 18 Aralık'ta yayında. Asistanın AS1-1…AS1-7'si ve
  AS1-8'in hafıza yarısı yayında (0.112.0, 0.114.0, 0.117.0, 0.122.0, 0.185.0); kalan AS1-8'in izin yarısı ("BURADAN DEVAM" tablosu, 9.
  satır) ve AS1-9 (T34).
- Hobby döneminden kalan anmalar (DP1, 17 Ara): Pro'nun sınırları Vercel belgesinden okundu ve DEPLOY § 8, BILDIRIMLER,
  HAFTALIK-OZET, KONTROL-LISTELERI, PARASUT, HATA-KAYDI'na yazıldı (26 Ekim dağıtım sınırı olayı tarih olarak kaldı);
  `docs/planlar/` altındaki eski plan ve denetim belgeleri (BRIEF2, CRITIQUE2, HIZ-OLCUMU, fotograf, haftalik,
  k5-p7-tasarim, mcp, modpos-api, ops, siparis, denetim-2026-10-26) tarihsel kayıt olarak kaldı.

## 5. Sahipte

**Yönetici şube kapsamı (0.130.0 yayına girince; adım adım `docs/DEPLOY.md` › Asıl yöneticiyi başka hesaba devretmek)**
1. Asıl yönetici başka hesaba geçecekse: `LADMIN_ANA_ADMIN`'i önce bugünkü adrese sabitlemek, yeni hesabı "Bütün şubeler" ile
   açmak, parolasını ve iki adımlısını kendisine kurdurmak, konsolda doğrulamak, sonra değişkeni yeni adrese çevirip Redeploy.
2. Yeni asıl yöneticinin parola kurtarma kodlarını üretip çevrimdışı saklamak.
3. Öbür yöneticileri kendi şubeleriyle sınırlamak (kafeleri işletende online kanal dahil bütün Türk lirası şubeleri).
4. Bildirim adreslerini ve şubelerin kasa raporu listelerini elden geçirmek: "bütün şubeler" adresinde yalnız her şubeyi
   görmesi gereken kalır.
5. Sınırlanan yöneticinin eskiden kurduğu şubede kasa anahtarını ve ilk PIN'leri yenilemek, parolasını onun yazdığı
   hesaplara sıfırlama bağlantısı göndermek.
6. AsilPOS Uzaktan üye listesini gözden geçirmek.
7. Mağazanın sahibini, şubenin sayfasından o şubeyle sınırlı yönetici olarak davet etmek.
8. Sınırlanan yöneticiyle girip şube seçiciyi, Kullanıcılar'ı, zili ve ertesi sabahın e-postasını denetlemek.

**20 Aralık'tan sorular**
- ~~Tedarikçi dökümündeki ETİKET ve KASA hangi para biriminde?~~ **Yanıtlandı (sahip, 20 Aralık akşamı): "Madame Coco
  Kenya'da, ona göre; önerdiğin gibi devam et."** Tutarlar Kenya şubesinin parasıdır (şilin), çevrim yok; eşleme önerildiği
  gibi kalır: KASA satış fiyatı, ETİKET liste fiyatı. Kodda değişiklik gerekmedi (0.111.0 böyle çalışıyor). Dosyayı sahip
  yükler: Kenya mağazası seçiliyken Mağaza › Ürünler › İçe aktar; ön izleme ne yazılacağını gösterir, yükleme geri
  alınabilir. Kenya'da Paraşüt yok (yalnız Türkiye şubeleri), döküm Paraşüt'e dokunmaz.
- Zayi kaydı düzeltilebilsin mi? Bugün yalnız eklenir ve silinir; düzeltme geçmiş ayın maliyetini değiştirir.
- ~~Raf etiketi çıktısı (KP-52) ve fiyatsız hediye fişi (KP-36)~~ **Yanıtlandı (sahip: evet).** Hediye fişi kasanın
  0.95.0'ında, raf ve ürün etiketi panelin 0.139.0'ında (`docs/PERAKENDE-KATALOG.md` §9.10).
- ~~Tedarikçi dökümünde kategorisi boş kalan yedi madde kodu öneki hangi kategoriye girsin?~~ Kapandı (0.117.1): kategorisiz kalan 68 üründen
  2'si kaldı (`1KRYLS`), kategorileri ürünün sayfasından verilir.
- Dökümden gelen üründe beden niteliğinin Türkçe adı "Beden", şablonun Türkçe sütunu "Ebat". Tek ad olsun mu? Soru yalnız
  dili Türkçe olan mağaza için; karar gelince kütükteki ad değişir.

**Gider denetiminden sorular (9 Ara gece; tutar değiştirilmedi, yalnız soruldu)**
- Kira stopajı Temmuz–Kasım Gelir-gider'de 25.000 ₺, Aralık'ta 20.000 ₺ (resmi 100.000 brütün %20'si; sabit giderin notu ve
  testler 20.000 diyor). Geçmiş aylardaki 25.000 doğru mu (net 100.000'in brüte çevrilmiş hâli)? Yanlışsa 5 ayda 25.000 ₺ fazla.
- "İnternet / telefon / diğer" Temmuz–Kasım 1.600 ₺, Aralık'tan 0 ("DOLDURUN"). Gider bitti mi?
- Eylül'de influencer iki yoldan sayılıyor olabilir: sabit "Influencer" hücresine 35.000 ₺ elle yazılı (kalem Ağustos'ta
  bitmiş) ve Aylık harcamalar'da Influencer 42.000 ₺. İkisi ayrı ödeme mi?
- VIA PERAKENDE 150.000 ₺ "16.12.2026–15.03.2027 STAND KİRA BEDELİ" faturası Tuzla'ya bağlı; Viaport Marina'nınki mi, yeni
  bir stand mı? (Kira & AVM Gelir-gider'e girmez; şubesi Faturalar ve ödemeler görünümünü etkiler.)
- Instagram reklamı ve Influencer Kasım ve Aralık için girilmedi; su faturası Kasım için girilmedi.
- Gecikmiş 4 ödeme (24.507 ₺; en büyüğü AEM Lojistik 16.764 ₺).


**Sahibe sorular (5 Aralık; ana oturum sorar, sade Türkçe)**
1. Yeni bir ürün iki şubeye birlikte açılınca Marina kendi açılış fiyatını korusun mu? Bugün iki şube de ana fiyatı izliyor
   (öneri: evet, siteye bağlı üründeki gibi).
2. MK4-b2 için canlı veritabanının tam yedeği bu bilgisayara indirilsin mi (geri yükleme provası için)?
3. L12 aşama 2: taze tam yedek alınsın mı; plan dışında kalan iki eski adlı alan (banka POS'taki ve fotoğraf karşılaştırmasındaki)
   ne olsun?
4. (kapandı: eski kasa kurulum kodlarının (G2) süresi 18 Aralık'ta doldu, iptal işi düştü; numara öbür soruların numarası
   kaymasın diye duruyor)
5. Yeni şube kurulum sihirbazının (KS1) 9 sorusu (`docs/planlar/ks1-sube-sihirbazi.md`).
6. Sitedeki e-Arşiv belgesinde muhasebeciye yazılmış 11 soru kalsın mı (MANTIKSIZLAR §3)?
7. EX1 PR12 kesinti sorusu; EX1 PR16 tahminde takvim günü (~%3 oynar); ST1-9 şube görünümünde mal maliyeti defterden.
8. ~~Marina'daki 16 yerel Kenya kopyası satıştan kalksın mı?~~ **Yanıtlandı (14 Ara): satışta kalır** (kasa deposunun
   `docs/KALANLAR.md`'si).
9. Kasada gözünüze batan somut bir tasarım kusuru var mı? Varsa gösterin, düzeltilir.
10. (8 Ara, #433) Şunlar kaldırılsın mı? Kullanılmayan kıyas kartı (`kiyas-card.tsx`), kör sayım kartı (geçiş öncesi için),
    `/panel/sube-ekleme` yönlendirmesi, Ayarlar'daki geriye dönük şube atama kartı, Yardım'daki `ModposOnly` düzeneği,
    "modpos-baglanti" satış kaynağı türü, Satışlar'da eski aylar için "Satır ekle", Fiyatlar metninin karma/eski kasa
    sürümleri, Yardım'daki ÖKC geliştirici metni. Ayrıca Ayarlar'da Tuzla'nın kasa programı ve geçiş günü AsilPOS mu
    (öyleyse eski kasa bölümleri zaten gizlenir)?
10. Bir ürün siteye bağlanınca Marina kendi fiyatında kalır, Tuzla sitedeki fiyatı alır. Sitedeki fiyat ile paneldeki ana fiyat
    farklıysa iki şube ayrışır (örnek: Tuzla 100, Marina 95). İstenen bu mu? **Yanıtlandı: öneri kabul** (#410'da uygulandı).
11. Marina'nın bir boyda kendi fiyatı varsa, ürün bağlanınca öbür boyu da o günkü fiyatında sabitlenir ve artık Tuzla'yı
    izlemez. İstenen bu mu? **Yanıtlandı: öneri kabul** (#410'da uygulandı).
12. ~~Paraşüt'te kapalı bir aydaki fatura sonradan değişirse (tutar, tarih, satır) o ayın rakamı kendiliğinden değişiyor; şu an
    yalnız uyarı çıkıyor. Kapalı aydaki fatura değişikliği kilitlensin ve onaya mı düşsün?~~ **Yanıtlandı: kilitlenir, onaya
    düşer** (#411, 0.57.2, 6 Ara birleşti).
13. Siteye bağlamada kalem bölünmesi düzeltmesinden (#410) önce bölünmüş, panelde tek L'si kalmış ürünlerde L hâlâ eski M'nin
    şube fiyatından satıyor olabilir (örnek: Marina'da L 140 yerine 120 ₺). Bu ürünler bir kerelik taranıp L'nin kendi fiyatına
    çevrilsin mi? Çevrilirse canlıdaki L fiyatları değişir; önce etkilenen ürün listesi gösterilir. (Öneri: evet, listeyi görüp.)

**ACİL, güvenlik**
- **Üç depo herkese açık:** `lafmaliyet`, `lafpos`, `laffogato` PUBLIC (`lafmobil` gizli). **Sahip kararı (5 Ara 23:43): şimdilik
  açık kalır** (gizlenince GitHub Actions dakikaları paralı olur: ayda brüt ~500–1050 $, dahil 300 $). Main için koruma kuralları
  ayrıca.
- **Sızmış anahtarları döndürmek (sahipte):** Anthropic ve Geliver; depo sırrı `ANTHROPIC_API_KEY` (PR incelemesi işi çalışmıyor, engel değil).
- **İki adımlı doğrulama (sahipte):** asıl yönetici hesabında; Vercel'de `ADMIN_2FA_REQUIRED=1`.

**Anahtar ve hesap**
- `lafpos` › Production'a `ELEVENLABS_API_KEY` (sahipte) (paneldekiyle aynı; "Sensitive" değil) ve o anahtara "Pronunciation Dictionaries" yazma izni.
- Claude in Chrome'u yeni hesapla bağlamak (durum e-postası).
- Cloudflare R2 kovası ve anahtarı (P8/K6). (`CSP_ENFORCE=1` 5 Ara 23:40'ta girildi, 6 Ara'da doğrulandı.)
- Yemeksepeti (NextGen) bilgileri `lafpos`'a; Migros Yemek API başvurusu; Pavo UniCloud; Getir/Yemeksepeti canlı deneme.
- Hesaplar: UptimeRobot, Coolify taşıma, Supabase,
  Sentry, mağaza işleri; Gafdigi'deki ModPOS API anahtarının iptali. Kasa: kod imzası sertifikası; şube başına kafe anahtarı; Merkez TOTP.
- **E-posta gönderimi (17 Ara; parola sıfırlama, yeni cihaz ve kilit uyarısı, sabah özeti, kasa raporu e-postaları bugün gitmiyor):**
  Resend hesabı → laffogato.net alan adını Resend'de doğrulama (Resend'in verdiği DNS kayıtları alan adının DNS'ine) → API
  anahtarı → Vercel › lafmaliyet › Settings › Environment Variables › Production'a `RESEND_API_KEY` ve `EMAIL_FROM`
  (`L'Affogato Panel <bildirim@laffogato.net>`) → Redeploy. Konsol › Yöneticiler'deki "E-posta gönderimi" kartı açılınca "açık" der.
- **Asıl yönetici: parola kurtarma kodları (17 Ara, HS2):** konsol › Yöneticiler › Parola kurtarma kodları › Kod oluştur; kodları
  yazdırıp güvenli yerde saklayın. E-posta kapalıyken parolanızı unutursanız tek yol budur (sonrası komut satırı betiği).

**Kararlar (hepsinin önerisi var; işi durdurmaz)**
- Fiyatlar: Java House Cinnamon Cookies 150 mi 169 mu (Marina satırı 169); FİYAT-ONAY paketi (Lotus Magnolya Marina, Crunchy
  Granola, Cinnamon Cookies, Kış Çayı, Protein Shake L 270 ₺).
- Nakit planında yemek kartı komisyonu kesintiyle mi faturayla mı (şimdi %6 kesinti; "faturayla" → `MEAL_CARD_CUT=0`).
- İptal ve ikram eden kişi AsilPOS'tan panele gitsin mi. Kasa: harcama ve teslim panele anında mı (işletme logosu alanı kasanın 0.133.0'ında geldi).
- Sadeleştirme: az kullanılan ekranların gizlenmesi (önce kullanım ölçülür); mal siparişi canlıda kullanılıyor mu; sitedeki
  `earsiv-oauth` dalı silinsin mi (panelde main'e girmiş 307 uzak dal 5 Ara 23:39'da silindi, 421 → 144).
- ModPOS: eski föydeki kişi adları (MK3'te yeniden sorulur); ~43 ürün notundaki "Patron (ModPOS)" cümlesi.
- Dışarıya satış, DS1'in 6 sorusu (`docs/planlar/disariya-satis.md` §7). Canlı test satırlarının temizliği (CL-TESTVERI).
- Silinenler 30 günü dolunca şubeyi kendiliğinden silmez; kalıcı silmeyi asıl yönetici adı yazarak yapar (MANTIKSIZLAR §1).
- Kalıcı silmede şubeye bağlı personel hesabı silinmez, pasif ve şubesiz olur; faturası olan şube faturalar taşınmadan silinmez.

**Veri (panelde)**
- **Tuzla'da işe başlama ayı boş çalışanın ayı, Aralık kapanmadan** (Maaşlar).
- Reçetesiz ürünler: Ürünler › Reçete yok süzgecindeki her ürün (sayı oradan okunur). Girilene dek maliyet "tahmini".
- Kasım sayımında tahmini kalemler (4oz karton bardak, taşıma çantası, 4'lü taşıyıcı, demlik çay); yenilebilir bardak Kasım
  faturası 4.410 adet; 26 hammadde hiçbir reçetede yok. Şubesiz faturalar stoğa girmez (Stok sayımı › Bekleyen girişler).

**Kafede ve teyit**
- Tuzla Beko'ya %20 KDV kısmını servise tanımlatmak. Teyit: 18 Kasım Tuzla "Karaoke Toplu" 7 × 1.000 TL; 12 Kasım iki aynı
  410 TL fiş; Tuzla 1 Aralık kasa farkı 2.066,15 ₺ eksik.
- Gün sonu rehberini asmak; teslim fişi çıktısı; ilk telefon yemek kartı satışında onay penceresi; kasa uyarı sesi ve duvar
  kâğıdı; "Java" ürünü kasada görünüyor mu; Marina'da müşteriye görünecek ürünler; logo görünüşü.
- Site yönetimi (laffogato.net/admin): "Masadan garson çağırma açık"ı kapatmak; şube sipariş e-postası alıcıları; audit saklama (10 yıl).

**Avukat:** Mesafeli Satış ve KVKK metni; KVKK m.9 (LM-L2), KEP/oda/IBAN (LM-L4), VERBİS (LM-L5), basılı belgeler (LM-L6); veri işleme eki.

## 6. Takvim

| Ne zaman | İş |
| --- | --- |
| 10 Aralık'tan sonra | Vercel `laffogato` projesinden `PARASUT_USERNAME` ve `PARASUT_PASSWORD` silinir: önce Paraşüt "bağlantıyı sına" yeşil mi; e-Arşiv durmaz; sahibe önce/sonra notu |
| Aralık ortası (Ocak'tan önce) | L10: 2027 asgari ücret, gelir vergisi tarifesi, PEK sınırları, asgari ücret desteği açıklanınca `ACIKLANAN_2027`'ye; Vergi ekranının 2027 kural dosyası (`src/lib/vergi/`, docs/VERGI.md) |
| 22–29 Aralık | SK-08 Vercel (Pro) ve Upstash kullanım kontrolü |
| 11 Aralık 05:00 | ✓ ST1-6: ilk dönemin açılışı dondu |
| 1 Ocak 2027'den önce | ST1-6 dilim 6-3b "Yeniden mühürle" canlıda ✓ (#398, 0.55.0, 5 Ara); ilk mühür en erken 1 Ocak sabahı |
| Aralık sonu sayımından sonra | ST1-6 kalan dilimler; ST1-6b ve ST1-8 |
| 31 Aralık gecesi – 1 Ocak | Yılbaşı gecesi CI izlenir (ay ve yıl sınırı testleri, 00:00–05:00) |
| İlk kurumsal sipariş | EF1: faturanın panelde e-Fatura görünmesi yoklanır (deneme faturası kesilmez) |
| Marina panelde 1–2 gün sorunsuz | GEÇİŞ Tuzla |
| 30 Nisan 2027 | VERBİS (LM-L5) |

## 7. Geçerli kararlar

| Karar | Ne |
| --- | --- |
| Dil kişiye bağlı (21 Ara) | Panel, konsol, kasa ve Uzaktan her ekranda Türkçe ve İngilizce; dil kişinin, seçmeyende bugünkü kural. Fiş ve müşteri ekranı şubenin dilinde; muhasebeciye ve devlete giden dosya hep Türkçe (docs/DIL.md). S-08'in "Panel şimdilik Türkçe" kararının yerine geçti |
| Muhasebeci erişimi kaldırıldı (4 Ara, #362) | Rol verilemez, giriş yok; var olan hesaplar silinmedi, pasif. Muhasebe paketi Ayarlar › Muhasebe paketi'nden indirilir; paket e-postası yok |
| İkiz eşleme (kasa #291 ile) | İKİZ-OTO onayı beklerken ve eski sürümlü kasada elle uygulama kapalı; açıkken yalnız ekranda görülen (seçilen) notsuz kesin satırlar yazılır, arada değişen satır atlanır; gerisi (elle eşlenen çiftler, L'Af Chocolate gizleme, test ürünleri) ürün ürün |
| Şubeler ve site (29 Kas) | Her şubenin menüsü ve fiyatı kendi; web menüsü Tuzla'nın; uygulamada iki şube ayrı (konuma göre, elle de seçilir); online sipariş iki şubede, Marina'da yalnız uygulamadan; masa QR iki şubede; garson çağırma kapalı; kasa menüyü panelden alır; görsel deposu Cloudflare R2; ürün adları İngilizce, boysuz; "Cookie Aşkı (Dondurmalı)" adı kalır |
| SGK işveren oranı | Teşvik yok, %19,75, Aralık 2026'dan; kapalı aylar değişmedi |
| Hesap kuralı sürümü | Sürüm 2 (tek kuruş) ve sürüm 3 (personel yasal bordrodan) Aralık 2026'dan; kapalı aylar sürüm 1'de kalır; bundan sonrası değişmez |
| Dışarıya satış modeli | A: bağımsız işletmeye ayrı panel ve veritabanı (sitesiz); B: franchise L'Affogato panelinde şube. Sitesiz şubede açık/kapalı = kasanın günü |
| Sürekli stok (ST1) | Kasım ay sonu sayımından başlar; öncesi değişmez; Gelir-gider mal maliyeti değişmez |
| Stok mührü (5 Ara, sahip adına; itirazın varsa söyle) | Mühürlü döneme tarihli yazım reddedilir. Ret metni: "o dönemin sayımı o günkü hareketi zaten içerir, yeniden girmeyin; hareket sayımdan sonra olduysa bugünün tarihiyle girin"; transfer ve iptal için ayrı metin. Kasaya ret 400 `field: "donem"` ile döner (kasadaki okunur metin kasa 0.33.2'de). Gönderen alıcıdan sonra mühürlenirse çıkışını alıcının saklı girişine sabitler, farkı ayrı "transfer değerleme farkı" satırına yazar; alıcı her zaman kendi kesimiyle okur (MANTIKSIZLAR §2). Stok farkı raporu sayım farkını ve değerleme farkını ayrı gösterir |
| Mühürleme işleyişi (5 Ara, sahip adına; itirazın varsa söyle) | Günlük iş bir sabahta şube başına en çok bir dönem mühürler (birikmiş dönem sonraki sabahlara). Mühür üç nedenle bekler: sayım kesinleşmedi (olağan, sessiz); geçici (yarış ya da kilit; not, ertesi sabah yeniden); engel (maliyeti okunamayan gelen transfer; kendiliğinden çözülmez). Engel günlük işi "kısmen" yapar, yöneticiye zilde ve sabah e-postasında ne yapılacağını söyleyen kısa satır gider; engel varken kart ve pencere "kendiliğinden mühürlenir" demez, düğme kapalıdır. Kendiliğinden açılış dondurma ve mühür yöneticilere telefon bildirimi ve Son gönderimler kaydı düşer (zilde görünmez; elle mühür bildirim göndermez). Düğme ekrandaki dönemi ve ayı gönderir, uyuşmazsa yazılmaz. Onay penceresi dönemde bekleyen giriş, satış ve gelmeyen gün sonu sayılarını söyler; "Ayı kapat" penceresi ertesi sabah stok açılışının/döneminin kesinleşeceğini söyler |
| Asistan (EL1) | Ses kanalına yalnız izin listesi gider (tedarikçi faturaları ve kira/fatura/abonelik/sigorta hatırlatıcıları ad ve tutarla, gerisi sayı); fiyat yalnız öneri (Onaylar'a); yazı dökümü 90 gün, ses saklanmaz, görüşme 10 dk, 100 USD uyarısı. İçgörüler (AI1) ElevenLabs kullanmaz |
| Panelde girilen şube fiyatı ezilmez | Site aynası elle girilmiş yürürlükteki şube fiyatını hiçbir yolda ezmez |
| Mağazanın KDV'si (14 Aralık 2026, sahip) | "KDV'yi şubeler kendi belirleyebilsinler. ve ülkeye göre de sen en güncel olanını çekebilirsin". Mağaza şubesi varsayılan KDV'sini ülkesinin güncel oranlarından seçer (Türkiye %20 genel, %10 ve %1 indirimli, %0 istisna; Kenya B %16, C %0, A muaf; E ve D sunulmaz); yönetici ve o mağazanın müdürü değiştirir; ürün kendi oranını seçebilir. Türkiye'de seçim yoksa kendi oranı olmayan ürün kasaya gitmez (oran tahmin edilmez). Kafelere hiçbir şey eklenmez. Oran tablosu panelde elle güncellenir (kaynak ve tarih docs/PERAKENDE-KATALOG.md §7.1) |
| Diğer | GERİ1 önceki sürüme dönüş kasadan ve Uzaktan'dan; sitenin e-Arşiv OAuth geçişi (O2) iptal (PT1); mobil paket tavanı yükseltilmez; Marina'nın ModPOS geçmişi aktarılmadı (MP4); şube başına elle Açık/Kapalı (site #324) |
